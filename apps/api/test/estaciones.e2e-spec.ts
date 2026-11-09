import { randomUUID } from 'node:crypto';
import { type AddressInfo } from 'node:net';
import { type INestApplication } from '@nestjs/common';
import {
  type BillingOverviewDto,
  type DishDto,
  type KdsTicketDto,
  type KdsTicketPayload,
  type OrderDto,
  type PeriodReportDto,
  type ReadyItemDto,
  SocketCommands,
  SocketEvents,
  type TableOverviewDto,
  type WaiterItemReadyPayload,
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

/**
 * Platos que se preparan en varias estaciones (arroz con carne asada: arroz en Cocina, carne en
 * Parrilla) y el nombre de la persona en la mesa.
 */
describe('Platos en varias estaciones y nombre en la mesa (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let baseUrl: string;
  let r: TestRestaurant;
  let other: TestRestaurant;
  let t: Awaited<ReturnType<typeof sessionsFor>>;
  let cocina: string;
  let parrilla: string;
  let arroz: DishDto;
  let jugo: DishDto;
  let mesa: string;
  const sockets: Socket[] = [];
  const http = () => request(app.getHttpServer());
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));

  function next<T>(s: Socket, event: string, timeoutMs = 3000): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`No llegó ${event}`)), timeoutMs);
      s.once(event, (p: T) => {
        clearTimeout(timer);
        resolve(p);
      });
    });
  }

  async function socketFor(token: string): Promise<Socket> {
    const s = io(baseUrl, { auth: { token }, transports: ['websocket'], forceNew: true });
    sockets.push(s);
    await new Promise<void>((res, rej) => {
      s.on('connect', () => res());
      s.on('connect_error', rej);
    });
    return s;
  }

  const item = (dishId: string, quantity = 1) => ({ clientId: randomUUID(), dishId, quantity });

  async function setStatus(itemIds: string[], status: 'EN_PREPARACION' | 'LISTO') {
    await http()
      .post('/api/kds/items/status')
      .set(as(t.cook))
      .send({ itemIds, status })
      .expect(200);
  }

  beforeAll(async () => {
    app = await bootApp();
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    r = await createTestRestaurant(prisma, 'estaciones');
    other = await createTestRestaurant(prisma, 'estaciones-otro');
    t = await sessionsFor(app, r);
    const owner = as(t.owner);
    const id = (res: request.Response) => (res.body as { id: string }).id;
    cocina = id(await http().post('/api/stations').set(owner).send({ name: 'Cocina' }).expect(201));
    parrilla = id(
      await http().post('/api/stations').set(owner).send({ name: 'Parrilla' }).expect(201),
    );
    const cat = id(
      await http().post('/api/categories').set(owner).send({ name: 'Platos' }).expect(201),
    );
    arroz = (
      await http()
        .post('/api/dishes')
        .set(owner)
        .send({
          name: 'Arroz con carne asada',
          priceCents: 800,
          categoryId: cat,
          stationId: cocina,
          // La principal repetida se ignora.
          extraStationIds: [parrilla, cocina],
        })
        .expect(201)
    ).body as DishDto;
    jugo = (
      await http()
        .post('/api/dishes')
        .set(owner)
        .send({ name: 'Jugo', priceCents: 200, categoryId: cat, stationId: cocina })
        .expect(201)
    ).body as DishDto;
    mesa = id(
      await http().post('/api/tables').set(owner).send({ name: 'Mesa 1', capacity: 4 }).expect(201),
    );
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await deleteRestaurants(prisma, [r.id, other.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('el menú guarda las estaciones adicionales y las valida', async () => {
    expect(arroz.extraStationIds).toEqual([parrilla]);
    expect(jugo.extraStationIds).toEqual([]);

    // Una estación de otro restaurante no se acepta.
    const foreign = await prisma.station.create({
      data: { restaurantId: other.id, name: 'Ajena' },
    });
    await http()
      .patch(`/api/dishes/${jugo.id}`)
      .set(as(t.owner))
      .send({ extraStationIds: [foreign.id] })
      .expect(400);

    // No se puede desactivar una estación que algún plato usa como adicional.
    await http()
      .patch(`/api/stations/${parrilla}`)
      .set(as(t.owner))
      .send({ active: false })
      .expect(409);
  });

  it('el pedido se divide: cada estación recibe el plato, el mesero lo ve como uno solo', async () => {
    const waiterSocket = await socketFor(t.waiter);
    const cocinaScreen = await socketFor(t.cook);
    const parrillaScreen = await socketFor(t.cook);
    await cocinaScreen.emitWithAck(SocketCommands.STATION_JOIN, { stationId: cocina });
    await parrillaScreen.emitWithAck(SocketCommands.STATION_JOIN, { stationId: parrilla });
    const ticketCocina = next<KdsTicketPayload>(cocinaScreen, SocketEvents.KDS_TICKET_NEW);
    const ticketParrilla = next<KdsTicketPayload>(parrillaScreen, SocketEvents.KDS_TICKET_NEW);

    const body = {
      clientId: randomUUID(),
      roundClientId: randomUUID(),
      tableId: mesa,
      guestName: '  Sr.   López ',
      items: [item(arroz.id, 2), item(jugo.id)],
    };
    const order = (await http().post('/api/orders').set(as(t.waiter)).send(body).expect(201))
      .body as OrderDto;

    expect(order.guestName).toBe('Sr. López');
    expect(order.items.map((i) => i.dishName)).toEqual(['Arroz con carne asada', 'Jugo']);
    const plato = order.items[0]!;
    expect(plato.stations.map((s) => s.stationName)).toEqual(['Cocina', 'Parrilla']);
    expect(plato.status).toBe('PENDIENTE');
    // Se cobra una vez: 2 × 8,00 + 2,00.
    expect(order.totals.grossCents).toBe(1800);

    // Cada pantalla recibe el plato completo, con el nombre de la mesa.
    const tc = await ticketCocina;
    const tp = await ticketParrilla;
    expect(tc.guestName).toBe('Sr. López');
    expect(tc.items.map((i) => `${i.quantity}× ${i.dishName}`)).toEqual([
      '2× Arroz con carne asada',
      '1× Jugo',
    ]);
    expect(tp.items.map((i) => `${i.quantity}× ${i.dishName}`)).toEqual([
      '2× Arroz con carne asada',
    ]);
    const parteParrilla = tp.items[0]!.id;
    const parteCocina = plato.stations[0]!.itemId;
    expect(parteParrilla).toBe(plato.stations[1]!.itemId);

    // Reenvío del mismo pedido (sin conexión): no duplica ni el plato ni sus partes.
    await http().post('/api/orders').set(as(t.waiter)).send(body).expect(200);
    expect(await prisma.orderItem.count({ where: { orderId: order.id } })).toBe(3);

    // ── Cocina termina el arroz: el mesero todavía NO recibe aviso.
    let ready: WaiterItemReadyPayload | null = null;
    waiterSocket.on(SocketEvents.WAITER_ITEM_READY, (p: WaiterItemReadyPayload) => (ready = p));
    await setStatus([parteCocina], 'LISTO');
    await wait(300);
    expect(ready).toBeNull();
    let detail = (await http().get(`/api/orders/${order.id}`).set(as(t.waiter)).expect(200))
      .body as OrderDto;
    expect(detail.items[0]!.status).toBe('EN_PREPARACION');
    expect(detail.items[0]!.stations.map((s) => s.status)).toEqual(['LISTO', 'PENDIENTE']);
    const listos = (await http().get('/api/ready-items').set(as(t.waiter)).expect(200))
      .body as ReadyItemDto[];
    expect(listos.filter((i) => i.orderId === order.id)).toEqual([]);

    // ── Parrilla termina la carne: ahora sí, un solo aviso con el plato completo.
    const aviso = next<WaiterItemReadyPayload>(waiterSocket, SocketEvents.WAITER_ITEM_READY);
    await setStatus([parteParrilla], 'LISTO');
    expect(await aviso).toMatchObject({
      stationName: 'Cocina y Parrilla',
      items: [{ id: plato.id, dishName: 'Arroz con carne asada', quantity: 2 }],
    });
    const listos2 = (await http().get('/api/ready-items').set(as(t.waiter)).expect(200))
      .body as ReadyItemDto[];
    expect(listos2.filter((i) => i.orderId === order.id)).toEqual([
      expect.objectContaining({ id: plato.id, stationName: 'Cocina y Parrilla' }),
    ]);
    const overview = (await http().get('/api/tables/overview').set(as(t.waiter)).expect(200))
      .body as TableOverviewDto[];
    expect(overview[0]!.order).toMatchObject({
      guestName: 'Sr. López',
      counts: { PENDIENTE: 1, EN_PREPARACION: 0, LISTO: 2, ENTREGADO: 0 },
    });

    // ── El mesero entrega el plato: quedan entregadas sus dos partes.
    await http()
      .post('/api/order-items/deliver')
      .set(as(t.waiter))
      .send({ itemIds: [plato.id] })
      .expect(200);
    detail = (await http().get(`/api/orders/${order.id}`).set(as(t.waiter)).expect(200))
      .body as OrderDto;
    expect(detail.items[0]!.stations.map((s) => s.status)).toEqual(['ENTREGADO', 'ENTREGADO']);
    expect(detail.items[0]!.status).toBe('ENTREGADO');
  });

  it('cancelar el plato lo quita de todas las estaciones', async () => {
    const order = (await http().get(`/api/tables/${mesa}/order`).set(as(t.waiter)).expect(200))
      .body as OrderDto;
    const added = (
      await http()
        .post(`/api/orders/${order.id}/rounds`)
        .set(as(t.waiter))
        .send({ clientId: randomUUID(), items: [item(arroz.id)] })
        .expect(201)
    ).body as OrderDto;
    const nuevo = added.items.at(-1)!;

    const parrillaScreen = await socketFor(t.cook);
    await parrillaScreen.emitWithAck(SocketCommands.STATION_JOIN, { stationId: parrilla });
    const cancelado = next<{ itemId: string }>(parrillaScreen, SocketEvents.KDS_ITEM_CANCELLED);
    await http().post(`/api/order-items/${nuevo.id}/cancel`).set(as(t.waiter)).send({}).expect(200);
    expect((await cancelado).itemId).toBe(nuevo.stations[1]!.itemId);

    const rows = await prisma.orderItem.findMany({
      where: { OR: [{ id: nuevo.id }, { parentItemId: nuevo.id }] },
    });
    expect(rows.map((x) => x.status)).toEqual(['CANCELADO', 'CANCELADO']);
    const tickets = (
      await http().get(`/api/kds/stations/${parrilla}/tickets`).set(as(t.cook)).expect(200)
    ).body as KdsTicketDto[];
    expect(tickets.flatMap((tk) => tk.items).filter((i) => i.status !== 'CANCELADO')).toEqual([]);
  });

  it('el nombre de la mesa se cambia y se quita; cocina no puede cambiarlo', async () => {
    const order = (await http().get(`/api/tables/${mesa}/order`).set(as(t.waiter)).expect(200))
      .body as OrderDto;
    const renamed = (
      await http()
        .post(`/api/orders/${order.id}/guest-name`)
        .set(as(t.waiter))
        .send({ guestName: 'Cumpleaños Andrea' })
        .expect(200)
    ).body as OrderDto;
    expect(renamed.guestName).toBe('Cumpleaños Andrea');
    await http()
      .post(`/api/orders/${order.id}/guest-name`)
      .set(as(t.cook))
      .send({ guestName: 'X' })
      .expect(403);
    await http()
      .post(`/api/orders/${order.id}/guest-name`)
      .set(as(t.waiter))
      .send({ guestName: 'x'.repeat(61) })
      .expect(400);
    const cleared = (
      await http()
        .post(`/api/orders/${order.id}/guest-name`)
        .set(as(t.waiter))
        .send({ guestName: '' })
        .expect(200)
    ).body as OrderDto;
    expect(cleared.guestName).toBeNull();
    await http()
      .post(`/api/orders/${order.id}/guest-name`)
      .set(as(t.waiter))
      .send({ guestName: 'Sr. López' })
      .expect(200);
  });

  it('caja cobra el plato una sola vez y la mesa queda libre', async () => {
    const order = (await http().get(`/api/tables/${mesa}/order`).set(as(t.waiter)).expect(200))
      .body as OrderDto;
    await http()
      .post('/api/cash-sessions/open')
      .set(as(t.cashier))
      .send({ openingCents: 0 })
      .expect(201);
    // Solo aparecen los platos, no las partes de otras estaciones.
    const overview = (
      await http().get(`/api/orders/${order.id}/billing`).set(as(t.cashier)).expect(200)
    ).body as BillingOverviewDto;
    expect(overview.guestName).toBe('Sr. López');
    expect(overview.items.map((i) => i.dishName)).toEqual(['Arroz con carne asada', 'Jugo']);
    expect(overview.items[0]!.notDelivered).toBe(false);
    expect(overview.items[1]!.notDelivered).toBe(true);

    const one = (
      await http()
        .post(`/api/orders/${order.id}/bills`)
        .set(as(t.cashier))
        .send({ mode: 'NINGUNA' })
        .expect(200)
    ).body as BillingOverviewDto;
    const bill = one.bills[0]!;
    expect(bill.grossCents).toBe(1800);
    const paid = (
      await http()
        .post(`/api/bills/${bill.id}/pay`)
        .set(as(t.cashier))
        .send({
          customer: { idType: 'CONSUMIDOR_FINAL' },
          payments: [{ method: 'TARJETA', amountCents: bill.totalCents }],
        })
        .expect(200)
    ).body as { orderClosed: boolean };
    // Las partes no se cobran por separado: el pedido se cierra.
    expect(paid.orderClosed).toBe(true);
  });

  it('reportes: el plato cuenta una vez y el tiempo de cada estación por separado', async () => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' });
    const rep = (
      await http().get(`/api/reports/period?from=${today}&to=${today}`).set(as(t.owner)).expect(200)
    ).body as PeriodReportDto;
    expect(rep.topDishes.find((d) => d.name === 'Arroz con carne asada')).toMatchObject({
      quantity: 2,
      salesCents: 1600,
    });
    expect(rep.stations.map((s) => [s.name, s.items])).toEqual([
      ['Cocina', 2],
      ['Parrilla', 2],
    ]);
    // La anulación aparece una vez (no una por estación).
    expect(rep.cancellations.map((c) => c.dishName)).toEqual(['Arroz con carne asada']);
    expect(rep.cancellations[0]!.guestName).toBe('Sr. López');
  });
});
