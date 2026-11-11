import { randomUUID } from 'node:crypto';
import { type AddressInfo } from 'node:net';
import { type INestApplication } from '@nestjs/common';
import {
  type KdsItemCancelledPayload,
  type KdsTicketPayload,
  type OrderDto,
  type SocketAck,
  SocketCommands,
  SocketEvents,
  type TableOverviewDto,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

type Sessions = Awaited<ReturnType<typeof sessionsFor>>;

describe('Pedidos y división por estación (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let baseUrl: string;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  const sockets: Socket[] = [];
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());

  // Datos del restaurante A
  const st = { cocina: '', parrilla: '' };
  const dish = { encebollado: '', churrasco: '', jugo: '', agotado: '' };
  const table = { m1: '', m2: '', m3: '' };
  let tableB = '';

  async function connect(token: string): Promise<Socket> {
    const s = io(baseUrl, { auth: { token }, transports: ['websocket'], forceNew: true });
    sockets.push(s);
    await new Promise<void>((resolve, reject) => {
      s.on('connect', () => resolve());
      s.on('connect_error', reject);
    });
    return s;
  }

  const joinStation = (s: Socket, stationId: string) =>
    s.emitWithAck(SocketCommands.STATION_JOIN, { stationId }) as Promise<SocketAck>;

  function collect<T>(s: Socket, event: string): T[] {
    const got: T[] = [];
    s.on(event, (p: T) => got.push(p));
    return got;
  }

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const item = (dishId: string, quantity = 1, notes?: string) => ({
    clientId: randomUUID(),
    dishId,
    quantity,
    ...(notes ? { notes } : {}),
  });

  const newOrder = (tableId: string, items: ReturnType<typeof item>[]) => ({
    clientId: randomUUID(),
    roundClientId: randomUUID(),
    tableId,
    guests: 2,
    items,
  });

  beforeAll(async () => {
    app = await bootApp();
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    a = await createTestRestaurant(prisma, 'ordA');
    b = await createTestRestaurant(prisma, 'ordB');
    sa = await sessionsFor(app, a);
    sb = await sessionsFor(app, b);

    const post = (path: string, body: object, token = sa.owner) =>
      http()
        .post(path)
        .set(bearer(token))
        .send(body)
        .expect(201)
        .then((r) => r.body.id as string);
    st.cocina = await post('/api/stations', { name: 'Cocina' });
    st.parrilla = await post('/api/stations', { name: 'Parrilla' });
    const cat = await post('/api/categories', { name: 'Platos' });
    const mk = (name: string, stationId: string, priceCents: number) =>
      post('/api/dishes', { name, stationId, categoryId: cat, priceCents });
    dish.encebollado = await mk('Encebollado', st.cocina, 550);
    dish.churrasco = await mk('Churrasco', st.parrilla, 950);
    dish.jugo = await mk('Jugo', st.cocina, 200);
    dish.agotado = await mk('Seco de chivo', st.cocina, 950);
    await http()
      .patch(`/api/dishes/${dish.agotado}/availability`)
      .set(bearer(sa.owner))
      .send({ available: false })
      .expect(200);
    table.m1 = await post('/api/tables', { name: 'Mesa 1', capacity: 4 });
    table.m2 = await post('/api/tables', { name: 'Mesa 2', capacity: 4 });
    table.m3 = await post('/api/tables', { name: 'Mesa 3', capacity: 2 });
    tableB = await post('/api/tables', { name: 'Mesa B', capacity: 4 }, sb.owner);
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  let order: OrderDto;

  it('el pedido con platos de 2 estaciones se divide: cada cocina recibe SOLO lo suyo', async () => {
    const cocina = await connect(sa.cook);
    const parrilla = await connect(sa.cook);
    const otherRestaurant = await connect(sb.cook);
    expect(await joinStation(cocina, st.cocina)).toEqual({ ok: true });
    expect(await joinStation(parrilla, st.parrilla)).toEqual({ ok: true });
    const atCocina = collect<KdsTicketPayload>(cocina, SocketEvents.KDS_TICKET_NEW);
    const atParrilla = collect<KdsTicketPayload>(parrilla, SocketEvents.KDS_TICKET_NEW);
    const atB = collect<KdsTicketPayload>(otherRestaurant, SocketEvents.KDS_TICKET_NEW);

    const res = await http()
      .post('/api/orders')
      .set(bearer(sa.waiter))
      .send(
        newOrder(table.m1, [
          item(dish.encebollado, 2, 'Sin cebolla'),
          item(dish.churrasco, 1, 'Término medio'),
          item(dish.jugo, 2),
        ]),
      )
      .expect(201);
    order = res.body;

    expect(order).toMatchObject({
      status: 'ABIERTO',
      tableName: 'Mesa 1',
      waiterName: a.waiter.name,
    });
    expect(order.items.map((i) => [i.dishName, i.stationName, i.status])).toEqual([
      ['Encebollado', 'Cocina', 'PENDIENTE'],
      ['Churrasco', 'Parrilla', 'PENDIENTE'],
      ['Jugo', 'Cocina', 'PENDIENTE'],
    ]);
    // Precio y nombre copiados al momento de la venta; totales con IVA incluido y servicio.
    expect(order.totals).toMatchObject({ grossCents: 2 * 550 + 950 + 2 * 200 });

    await wait(300);
    expect(atCocina).toHaveLength(1);
    expect(atCocina[0]!.items.map((i) => i.dishName)).toEqual(['Encebollado', 'Jugo']);
    expect(atCocina[0]!.items[0]).toMatchObject({ quantity: 2, notes: 'Sin cebolla' });
    expect(atParrilla).toHaveLength(1);
    expect(atParrilla[0]!.items.map((i) => i.dishName)).toEqual(['Churrasco']);
    expect(atParrilla[0]).toMatchObject({
      tableName: 'Mesa 1',
      orderNumber: order.number,
      roundNumber: 1,
    });
    expect(atB).toHaveLength(0);
  });

  it('reenviar el mismo pedido (reintento sin conexión) no lo duplica', async () => {
    const body = newOrder(table.m3, [item(dish.jugo)]);
    const first = await http().post('/api/orders').set(bearer(sa.waiter)).send(body).expect(201);
    const again = await http().post('/api/orders').set(bearer(sa.waiter)).send(body).expect(200);
    expect(again.body.id).toBe(first.body.id);
    expect(
      await prisma.order.count({ where: { restaurantId: a.id, clientId: body.clientId } }),
    ).toBe(1);
    expect(await prisma.orderItem.count({ where: { orderId: first.body.id } })).toBe(1);
  });

  it('una mesa ocupada no admite otro pedido', async () => {
    const res = await http()
      .post('/api/orders')
      .set(bearer(sa.waiter))
      .send(newOrder(table.m1, [item(dish.jugo)]))
      .expect(409);
    expect(res.body.message).toMatch(/Mesa 1 ya tiene un pedido abierto/);
  });

  it('un plato agotado se rechaza con su nombre', async () => {
    const res = await http()
      .post('/api/orders')
      .set(bearer(sa.waiter))
      .send(newOrder(table.m2, [item(dish.jugo), item(dish.agotado)]))
      .expect(409);
    expect(res.body.message).toBe('Agotado: Seco de chivo. Quítalo del pedido.');
    expect(await prisma.order.count({ where: { tableId: table.m2 } })).toBe(0);
  });

  it('no se puede pedir con mesa o platos de otro restaurante', async () => {
    await http()
      .post('/api/orders')
      .set(bearer(sa.waiter))
      .send(newOrder(tableB, [item(dish.jugo)]))
      .expect(404);
    await http()
      .post('/api/orders')
      .set(bearer(sb.waiter))
      .send(newOrder(tableB, [item(dish.jugo)]))
      .expect(400);
    await http().get(`/api/orders/${order.id}`).set(bearer(sb.waiter)).expect(404);
  });

  it('validación: cantidad, notas largas y pedido vacío', async () => {
    const res = await http()
      .post('/api/orders')
      .set(bearer(sa.waiter))
      .send(newOrder(table.m2, [{ ...item(dish.jugo), quantity: 0, notes: 'x'.repeat(200) }]))
      .expect(400);
    expect(res.body.details['items.0.quantity']).toContain('La cantidad mínima es 1.');
    expect(res.body.details['items.0.notes'][0]).toMatch(/hasta 140/);
    const empty = await http()
      .post('/api/orders')
      .set(bearer(sa.waiter))
      .send(newOrder(table.m2, []))
      .expect(400);
    expect(empty.body.details.items).toContain('Agrega al menos un plato.');
  });

  it('cocina y caja no pueden abrir mesas', async () => {
    await http()
      .post('/api/orders')
      .set(bearer(sa.cook))
      .send(newOrder(table.m2, [item(dish.jugo)]))
      .expect(403);
    await http()
      .post('/api/orders')
      .set(bearer(sa.cashier))
      .send(newOrder(table.m2, [item(dish.jugo)]))
      .expect(403);
  });

  it('una nueva ronda llega a cocina como tarjeta aparte (ronda 2)', async () => {
    const parrilla = await connect(sa.cook);
    await joinStation(parrilla, st.parrilla);
    const got = collect<KdsTicketPayload>(parrilla, SocketEvents.KDS_TICKET_NEW);

    const roundClientId = randomUUID();
    const res = await http()
      .post(`/api/orders/${order.id}/rounds`)
      .set(bearer(sa.waiter))
      .send({ clientId: roundClientId, items: [item(dish.churrasco, 2)] })
      .expect(201);
    expect(res.body.rounds).toHaveLength(2);
    // Reintento de la misma ronda: no duplica.
    await http()
      .post(`/api/orders/${order.id}/rounds`)
      .set(bearer(sa.waiter))
      .send({ clientId: roundClientId, items: [item(dish.churrasco, 2)] })
      .expect(200);
    expect(await prisma.orderRound.count({ where: { orderId: order.id } })).toBe(2);

    await wait(300);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ roundNumber: 2, stationId: st.parrilla });
    order = res.body;
  });

  describe('cancelaciones', () => {
    it('el mesero cancela un ítem PENDIENTE y la estación recibe el aviso', async () => {
      const cocina = await connect(sa.cook);
      await joinStation(cocina, st.cocina);
      const got = collect<KdsItemCancelledPayload>(cocina, SocketEvents.KDS_ITEM_CANCELLED);
      const jugo = order.items.find((i) => i.dishName === 'Jugo')!;

      const res = await http()
        .post(`/api/order-items/${jugo.id}/cancel`)
        .set(bearer(sa.waiter))
        .send({})
        .expect(200);
      const cancelled = (res.body as OrderDto).items.find((i) => i.id === jugo.id)!;
      expect(cancelled).toMatchObject({ status: 'CANCELADO', cancelledByName: a.waiter.name });
      // Los cancelados no se cobran.
      expect((res.body as OrderDto).totals.grossCents).toBe(order.totals.grossCents - 400);

      await wait(300);
      expect(got).toEqual([
        expect.objectContaining({ itemId: jugo.id, dishName: 'Jugo', quantity: 2 }),
      ]);
    });

    it('en preparación: el mesero NO puede; el cajero sí, con motivo obligatorio', async () => {
      const ence = order.items.find((i) => i.dishName === 'Encebollado')!;
      await prisma.orderItem.update({
        where: { id: ence.id },
        data: { status: 'EN_PREPARACION', preparingAt: new Date() },
      });

      const waiter = await http()
        .post(`/api/order-items/${ence.id}/cancel`)
        .set(bearer(sa.waiter))
        .send({ reason: 'Se equivocó de plato' })
        .expect(403);
      expect(waiter.body.message).toMatch(/solo el dueño, el supervisor o el cajero/);

      const noReason = await http()
        .post(`/api/order-items/${ence.id}/cancel`)
        .set(bearer(sa.cashier))
        .send({})
        .expect(400);
      expect(noReason.body.message).toBe('Indica el motivo de la cancelación.');

      await http()
        .post(`/api/order-items/${ence.id}/cancel`)
        .set(bearer(sa.cashier))
        .send({ reason: 'El cliente se retiró' })
        .expect(200);
      const ev = await prisma.domainEvent.findFirst({
        where: {
          restaurantId: a.id,
          type: 'item.cancelado',
          payload: { path: ['itemId'], equals: ence.id },
        },
      });
      expect(ev?.payload).toMatchObject({
        reason: 'El cliente se retiró',
        previousStatus: 'EN_PREPARACION',
      });
      expect(ev?.actorId).toBe(a.cashier.id);

      await http()
        .post(`/api/order-items/${ence.id}/cancel`)
        .set(bearer(sa.owner))
        .send({ reason: 'otra vez' })
        .expect(409);
    });
  });

  describe('mesas: estado, mover y pedir cuenta', () => {
    it('el resumen de mesas muestra libre / ocupada', async () => {
      const overview = (await http().get('/api/tables/overview').set(bearer(sa.waiter)).expect(200))
        .body as TableOverviewDto[];
      const m1 = overview.find((t) => t.id === table.m1)!;
      expect(m1.status).toBe('OCUPADA');
      expect(m1.order).toMatchObject({ number: order.number, waiterName: a.waiter.name });
      expect(m1.order!.counts.PENDIENTE).toBe(3); // 1 churrasco + 2 churrascos (los cancelados no cuentan)
      expect(overview.find((t) => t.id === table.m2)!.status).toBe('LIBRE');
    });

    it('mover a una mesa ocupada falla; a una libre funciona y la original queda libre', async () => {
      const busy = await http()
        .post(`/api/orders/${order.id}/move`)
        .set(bearer(sa.waiter))
        .send({ tableId: table.m3 })
        .expect(409);
      expect(busy.body.message).toMatch(/Mesa 3 está ocupada/);

      const moved = await http()
        .post(`/api/orders/${order.id}/move`)
        .set(bearer(sa.waiter))
        .send({ tableId: table.m2 })
        .expect(200);
      expect(moved.body.tableName).toBe('Mesa 2');
      const overview = (await http().get('/api/tables/overview').set(bearer(sa.waiter)))
        .body as TableOverviewDto[];
      expect(overview.find((t) => t.id === table.m1)!.status).toBe('LIBRE');
      expect(overview.find((t) => t.id === table.m2)!.status).toBe('OCUPADA');
    });

    it('pedir la cuenta pone la mesa "por cobrar"; pedir algo más la reabre', async () => {
      await http().post(`/api/orders/${order.id}/request-bill`).set(bearer(sa.waiter)).expect(200);
      let overview = (await http().get('/api/tables/overview').set(bearer(sa.cashier)))
        .body as TableOverviewDto[];
      expect(overview.find((t) => t.id === table.m2)!.status).toBe('POR_COBRAR');

      await http()
        .post(`/api/orders/${order.id}/rounds`)
        .set(bearer(sa.waiter))
        .send({ clientId: randomUUID(), items: [item(dish.jugo)] })
        .expect(201);
      overview = (await http().get('/api/tables/overview').set(bearer(sa.waiter)))
        .body as TableOverviewDto[];
      expect(overview.find((t) => t.id === table.m2)!.status).toBe('OCUPADA');
    });

    it('una mesa con todo cancelado se puede liberar; con platos por cobrar no', async () => {
      await http().post(`/api/orders/${order.id}/close-empty`).set(bearer(sa.waiter)).expect(409);

      const res = await http()
        .post('/api/orders')
        .set(bearer(sa.waiter))
        .send(newOrder(table.m1, [item(dish.jugo)]))
        .expect(201);
      const only = (res.body as OrderDto).items[0]!;
      await http()
        .post(`/api/order-items/${only.id}/cancel`)
        .set(bearer(sa.waiter))
        .send({})
        .expect(200);
      const closed = await http()
        .post(`/api/orders/${res.body.id}/close-empty`)
        .set(bearer(sa.waiter))
        .expect(200);
      expect(closed.body.status).toBe('CERRADO');
    });
  });

  it('la cocina de otro restaurante no puede suscribirse a una estación ajena', async () => {
    const s = await connect(sb.cook);
    expect(await joinStation(s, st.cocina)).toEqual({
      ok: false,
      message: 'La estación no existe.',
    });
    const waiter = await connect(sa.waiter);
    expect(await joinStation(waiter, st.cocina)).toMatchObject({ ok: false });
  });

  it('se registran los eventos de dominio del pedido', async () => {
    const types = (
      await prisma.domainEvent.findMany({ where: { restaurantId: a.id }, select: { type: true } })
    ).map((e) => e.type);
    for (const t of [
      'pedido.creado',
      'pedido.ronda_enviada',
      'item.cancelado',
      'pedido.movido',
      'pedido.cuenta_solicitada',
    ]) {
      expect(types).toContain(t);
    }
  });
});
