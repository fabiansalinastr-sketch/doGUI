import { randomUUID } from 'node:crypto';
import { type AddressInfo } from 'node:net';
import { type INestApplication } from '@nestjs/common';
import {
  type KdsChange,
  type KdsTicketDto,
  type OrderDto,
  type ReadyItemDto,
  SocketCommands,
  SocketEvents,
  type WaiterItemReadyPayload,
  type WaiterReadyUndonePayload,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { hashSecret, pinLookup } from '../src/auth/crypto';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  linkDevice,
  loginOwner,
  loginPin,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

type Sessions = Awaited<ReturnType<typeof sessionsFor>>;

describe('Pantalla de cocina y avisos al mesero (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let baseUrl: string;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  let waiter2Token: string;
  const sockets: Socket[] = [];
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const st = { cocina: '', parrilla: '' };
  const dish = { sopa: '', carne: '', jugo: '' };
  const tables: string[] = [];

  async function connect(token: string): Promise<Socket> {
    const s = io(baseUrl, { auth: { token }, transports: ['websocket'], forceNew: true });
    sockets.push(s);
    await new Promise<void>((resolve, reject) => {
      s.on('connect', () => resolve());
      s.on('connect_error', reject);
    });
    await wait(100);
    return s;
  }

  function collect<T>(s: Socket, event: string): T[] {
    const got: T[] = [];
    s.on(event, (p: T) => got.push(p));
    return got;
  }

  async function openOrder(
    tableId: string,
    token: string,
    items: { dishId: string; quantity: number }[],
  ) {
    const res = await http()
      .post('/api/orders')
      .set(bearer(token))
      .send({
        clientId: randomUUID(),
        roundClientId: randomUUID(),
        tableId,
        items: items.map((i) => ({ ...i, clientId: randomUUID() })),
      })
      .expect(201);
    return res.body as OrderDto;
  }

  const tickets = async (stationId: string, token = sa.cook) =>
    (await http().get(`/api/kds/stations/${stationId}/tickets`).set(bearer(token)).expect(200))
      .body as KdsTicketDto[];

  const setStatus = (itemIds: string[], status: string, token = sa.cook) =>
    http().post('/api/kds/items/status').set(bearer(token)).send({ itemIds, status });

  beforeAll(async () => {
    app = await bootApp();
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    a = await createTestRestaurant(prisma, 'kdsA');
    b = await createTestRestaurant(prisma, 'kdsB');
    sa = await sessionsFor(app, a);
    sb = await sessionsFor(app, b);

    // Segundo mesero en A, para comprobar que el aviso va solo al mesero del pedido.
    await prisma.user.create({
      data: {
        restaurantId: a.id,
        name: 'Mesero Dos',
        role: 'MESERO',
        pinHash: await hashSecret('1999'),
        pinLookup: pinLookup(process.env.AUTH_PIN_PEPPER!, a.id, '1999'),
      },
    });
    const { deviceToken } = await linkDevice(
      app,
      (await loginOwner(app, a)).accessToken,
      'Otro celular',
    );
    waiter2Token = (await loginPin(app, deviceToken, '1999').expect(200)).body.accessToken;

    const post = (path: string, body: object, token = sa.owner) =>
      http()
        .post(path)
        .set(bearer(token))
        .send(body)
        .expect(201)
        .then((r) => r.body.id as string);
    st.cocina = await post('/api/stations', { name: 'Cocina' });
    st.parrilla = await post('/api/stations', { name: 'Parrilla' });
    const cat = await post('/api/categories', { name: 'Todo' });
    dish.sopa = await post('/api/dishes', {
      name: 'Sopa',
      stationId: st.cocina,
      categoryId: cat,
      priceCents: 500,
    });
    dish.carne = await post('/api/dishes', {
      name: 'Carne',
      stationId: st.parrilla,
      categoryId: cat,
      priceCents: 900,
    });
    dish.jugo = await post('/api/dishes', {
      name: 'Jugo',
      stationId: st.cocina,
      categoryId: cat,
      priceCents: 200,
    });
    for (let i = 1; i <= 4; i++)
      tables.push(await post('/api/tables', { name: `Mesa ${i}`, capacity: 4 }));
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  let order1: OrderDto;

  it('cada estación ve solo sus tarjetas, de la más antigua a la más nueva', async () => {
    order1 = await openOrder(tables[0]!, sa.waiter, [
      { dishId: dish.sopa, quantity: 2 },
      { dishId: dish.carne, quantity: 1 },
      { dishId: dish.jugo, quantity: 1 },
    ]);
    await wait(20);
    await openOrder(tables[1]!, waiter2Token, [{ dishId: dish.sopa, quantity: 1 }]);

    const cocina = await tickets(st.cocina);
    expect(cocina.map((t) => [t.tableName, t.items.map((i) => i.dishName)])).toEqual([
      ['Mesa 1', ['Sopa', 'Jugo']],
      ['Mesa 2', ['Sopa']],
    ]);
    expect(cocina[0]).toMatchObject({
      orderNumber: order1.number,
      waiterName: a.waiter.name,
      roundNumber: 1,
    });

    const parrilla = await tickets(st.parrilla);
    expect(parrilla).toHaveLength(1);
    expect(parrilla[0]!.items.map((i) => i.dishName)).toEqual(['Carne']);
  });

  it('el mesero no puede usar la pantalla de cocina; otro restaurante no ve la estación', async () => {
    await http().get(`/api/kds/stations/${st.cocina}/tickets`).set(bearer(sa.waiter)).expect(403);
    await setStatus([order1.items[0]!.id], 'LISTO', sa.waiter).expect(403);
    await http().get(`/api/kds/stations/${st.cocina}/tickets`).set(bearer(sb.cook)).expect(404);
    await setStatus([order1.items[0]!.id], 'LISTO', sb.cook).expect(404);
  });

  it('preparar → listo: el mesero DEL PEDIDO recibe el aviso; el otro mesero no', async () => {
    const waiter1 = await connect(sa.waiter);
    const waiter2 = await connect(waiter2Token);
    const got1 = collect<WaiterItemReadyPayload>(waiter1, SocketEvents.WAITER_ITEM_READY);
    const got2 = collect<WaiterItemReadyPayload>(waiter2, SocketEvents.WAITER_ITEM_READY);
    const sopa = order1.items.find((i) => i.dishName === 'Sopa')!;

    const prep = await setStatus([sopa.id], 'EN_PREPARACION').expect(200);
    expect(prep.body.changes).toEqual([
      { itemId: sopa.id, from: 'PENDIENTE', to: 'EN_PREPARACION' },
    ]);
    await wait(200);
    expect(got1).toHaveLength(0); // "en preparación" no molesta al mesero

    await setStatus([sopa.id], 'LISTO').expect(200);
    await wait(300);
    expect(got1).toEqual([
      expect.objectContaining({
        orderId: order1.id,
        tableName: 'Mesa 1',
        stationName: 'Cocina',
        items: [{ id: sopa.id, dishName: 'Sopa', quantity: 2 }],
      }),
    ]);
    expect(got2).toHaveLength(0);

    const item = await prisma.orderItem.findUniqueOrThrow({ where: { id: sopa.id } });
    expect(item.preparingAt).not.toBeNull();
    expect(item.readyAt).not.toBeNull();
    expect(item.readyById).toBe(a.cook.id);
  });

  it('transiciones inválidas → 409 sin cambiar nada', async () => {
    const sopa = order1.items.find((i) => i.dishName === 'Sopa')!;
    const jugo = order1.items.find((i) => i.dishName === 'Jugo')!;
    const res = await setStatus([jugo.id, sopa.id], 'EN_PREPARACION').expect(409);
    expect(res.body.message).toMatch(/No se puede marcar: Sopa \(listo\)/);
    expect((await prisma.orderItem.findUniqueOrThrow({ where: { id: jugo.id } })).status).toBe(
      'PENDIENTE',
    );
  });

  it('"todo listo" de una tarjeta: pendiente pasa directo a listo y la tarjeta sale de la pantalla', async () => {
    const jugo = order1.items.find((i) => i.dishName === 'Jugo')!;
    await setStatus([jugo.id], 'LISTO').expect(200);
    const cocina = await tickets(st.cocina);
    expect(cocina.map((t) => t.tableName)).toEqual(['Mesa 2']);
  });

  it('deshacer dentro de la ventana devuelve el estado anterior y retira el aviso al mesero', async () => {
    const waiter1 = await connect(sa.waiter);
    const undone = collect<WaiterReadyUndonePayload>(waiter1, SocketEvents.WAITER_READY_UNDONE);
    const carne = order1.items.find((i) => i.dishName === 'Carne')!;

    const { changes } = (await setStatus([carne.id], 'LISTO').expect(200)).body as {
      changes: KdsChange[];
    };
    expect(changes).toEqual([{ itemId: carne.id, from: 'PENDIENTE', to: 'LISTO' }]);
    expect(await tickets(st.parrilla)).toHaveLength(0);

    await http().post('/api/kds/items/undo').set(bearer(sa.cook)).send({ changes }).expect(200);
    const item = await prisma.orderItem.findUniqueOrThrow({ where: { id: carne.id } });
    expect(item).toMatchObject({ status: 'PENDIENTE', preparingAt: null, readyAt: null });
    expect(await tickets(st.parrilla)).toHaveLength(1);

    await wait(300);
    expect(undone).toEqual([{ orderId: order1.id, itemIds: [carne.id] }]);
  });

  it('pasada la ventana, ya no se puede deshacer', async () => {
    const carne = order1.items.find((i) => i.dishName === 'Carne')!;
    const { changes } = (await setStatus([carne.id], 'EN_PREPARACION').expect(200)).body as {
      changes: KdsChange[];
    };
    await prisma.orderItem.update({
      where: { id: carne.id },
      data: { preparingAt: new Date(Date.now() - 20_000) },
    });
    const res = await http()
      .post('/api/kds/items/undo')
      .set(bearer(sa.cook))
      .send({ changes })
      .expect(409);
    expect(res.body.message).toMatch(/Pasó el tiempo para deshacer/);
  });

  it('otra pantalla de la misma estación se entera de los cambios', async () => {
    const screen = await connect(sa.cook);
    expect(
      await screen.emitWithAck(SocketCommands.STATION_JOIN, { stationId: st.parrilla }),
    ).toEqual({ ok: true });
    const got = collect<{ changes: KdsChange[] }>(screen, SocketEvents.KDS_ITEMS_UPDATED);
    const carne = order1.items.find((i) => i.dishName === 'Carne')!;
    await setStatus([carne.id], 'LISTO').expect(200);
    await wait(300);
    expect(got).toEqual([{ changes: [{ itemId: carne.id, from: 'EN_PREPARACION', to: 'LISTO' }] }]);
  });

  it('el mesero ve los platos listos y los entrega', async () => {
    const ready = (await http().get('/api/ready-items').set(bearer(sa.waiter)).expect(200))
      .body as ReadyItemDto[];
    const mine = ready.filter((r) => r.orderId === order1.id);
    expect(mine.map((r) => r.dishName).sort()).toEqual(['Carne', 'Jugo', 'Sopa']);

    // No se entrega algo que no está listo.
    const pending = (await openOrder(tables[2]!, sa.waiter, [{ dishId: dish.sopa, quantity: 1 }]))
      .items[0]!;
    const bad = await http()
      .post('/api/order-items/deliver')
      .set(bearer(sa.waiter))
      .send({ itemIds: [pending.id] })
      .expect(409);
    expect(bad.body.message).toMatch(/Solo se entregan platos listos/);

    await http()
      .post('/api/order-items/deliver')
      .set(bearer(sa.waiter))
      .send({ itemIds: mine.map((r) => r.id) })
      .expect(200);
    // Reenviar la misma entrega (p. ej. desde la cola sin conexión) no es un error.
    const again = await http()
      .post('/api/order-items/deliver')
      .set(bearer(sa.waiter))
      .send({ itemIds: mine.map((r) => r.id) })
      .expect(200);
    expect(again.body).toEqual({ delivered: 0 });
    const after = (await http().get('/api/ready-items').set(bearer(sa.waiter)))
      .body as ReadyItemDto[];
    expect(after.filter((r) => r.orderId === order1.id)).toHaveLength(0);

    const detail = (await http().get(`/api/orders/${order1.id}`).set(bearer(sa.waiter)))
      .body as OrderDto;
    expect(detail.items.every((i) => i.status === 'ENTREGADO')).toBe(true);
    expect(detail.items.every((i) => i.deliveredAt !== null)).toBe(true);
  });

  it('cocina no puede entregar; otro restaurante no puede entregar platos ajenos', async () => {
    const ready = (await openOrder(tables[3]!, sa.waiter, [{ dishId: dish.jugo, quantity: 1 }]))
      .items[0]!;
    await setStatus([ready.id], 'LISTO').expect(200);
    await http()
      .post('/api/order-items/deliver')
      .set(bearer(sa.cook))
      .send({ itemIds: [ready.id] })
      .expect(403);
    await http()
      .post('/api/order-items/deliver')
      .set(bearer(sb.waiter))
      .send({ itemIds: [ready.id] })
      .expect(404);
  });

  it('un plato cancelado no se puede preparar y se ve como cancelado en su tarjeta', async () => {
    const current = (await http().get(`/api/tables/${tables[1]}/order`).set(bearer(waiter2Token)))
      .body as OrderDto;
    const res = await http()
      .post(`/api/orders/${current.id}/rounds`)
      .set(bearer(waiter2Token))
      .send({
        clientId: randomUUID(),
        items: [
          { clientId: randomUUID(), dishId: dish.sopa, quantity: 1 },
          { clientId: randomUUID(), dishId: dish.jugo, quantity: 3 },
        ],
      })
      .expect(201);
    const round2 = (res.body as OrderDto).rounds.find((r) => r.number === 2)!;
    const jugo = (res.body as OrderDto).items.find(
      (i) => i.roundId === round2.id && i.dishName === 'Jugo',
    )!;
    await http()
      .post(`/api/order-items/${jugo.id}/cancel`)
      .set(bearer(waiter2Token))
      .send({})
      .expect(200);
    await setStatus([jugo.id], 'LISTO').expect(409);

    const card = (await tickets(st.cocina)).find((t) => t.roundId === round2.id)!;
    expect(card.items.map((i) => [i.dishName, i.status])).toEqual([
      ['Sopa', 'PENDIENTE'],
      ['Jugo', 'CANCELADO'],
    ]);
    expect(card.items[1]!.cancelReason).toBe('Antes de prepararse');
  });

  it('se registran eventos de preparación con tiempos para análisis', async () => {
    const ready = await prisma.domainEvent.findMany({
      where: { restaurantId: a.id, type: 'item.listo' },
    });
    expect(ready.length).toBeGreaterThan(0);
    expect(ready[0]!.payload).toMatchObject({
      prepSeconds: expect.any(Number),
      waitSeconds: expect.any(Number),
    });
    expect(
      await prisma.domainEvent.count({ where: { restaurantId: a.id, type: 'item.entregado' } }),
    ).toBe(3);
  });
});
