import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type BillingOverviewDto,
  type DeliveryJobDto,
  type DeliveryOverviewDto,
  type DeliveryReportDto,
  type DishDto,
  type MenuResponse,
  type PublicMenuDto,
  type PublicWebOrderDto,
  type UserDto,
  type WebOrderDto,
  type WebOrdersSummaryDto,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  linkDevice,
  loginPin,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

type Sessions = Awaited<ReturnType<typeof sessionsFor>>;

describe('Restaurante: pedidos online a domicilio y retiro (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  let slug = '';
  let sopa = '';
  let jugo = '';
  let centro = '';
  let driver: UserDto;
  let driverToken = '';
  let envio: PublicWebOrderDto;
  let envioId = '';
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());

  const pedir = (body: object) =>
    http()
      .post(`/api/pedir-publico/${slug}/pedidos`)
      .send({
        clientId: randomUUID(),
        privacyAccepted: true,
        delivery: 'ENVIO',
        payment: 'AL_RECIBIR',
        customerName: 'Ana Ruiz',
        phone: '0987654321',
        address: 'Urdesa Central, calle 3 #120',
        items: [
          { dishId: sopa, quantity: 2 },
          { dishId: jugo, quantity: 1 },
        ],
        ...body,
      });

  const list = async (token = sa.cashier) =>
    (await http().get('/api/web-orders').set(bearer(token)).expect(200)).body as WebOrderDto[];

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'webRA');
    b = await createTestRestaurant(prisma, 'webRB');
    slug = (await prisma.restaurant.findUniqueOrThrow({ where: { id: a.id } })).slug;
    sa = await sessionsFor(app, a);
    sb = await sessionsFor(app, b);
    const post = (path: string, body: object) =>
      http()
        .post(path)
        .set(bearer(sa.owner))
        .send(body)
        .expect(201)
        .then((r) => r.body.id as string);
    const st = await post('/api/stations', { name: 'Cocina' });
    const cat = await post('/api/categories', { name: 'Platos' });
    sopa = await post('/api/dishes', {
      name: 'Sopa',
      stationId: st,
      categoryId: cat,
      priceCents: 500,
    });
    jugo = await post('/api/dishes', {
      name: 'Jugo',
      stationId: st,
      categoryId: cat,
      priceCents: 250,
    });
    centro = await post('/api/delivery-zones', { name: 'Centro', feeCents: 200 });
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('cerrada hasta que el dueño la abre; muestra platos, zonas y reglas', async () => {
    await http().get(`/api/pedir-publico/${slug}`).expect(404);
    const s = (await http().get('/api/web-orders/resumen').set(bearer(sa.waiter)).expect(200))
      .body as WebOrdersSummaryDto;
    expect(s).toMatchObject({ enabled: false, nuevos: 0, abiertos: 0 });
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({ online: true, retiro: true, envio: true, envioMinCents: 800, whatsapp: '0991112233' })
      .expect(200);
    const m = (await http().get(`/api/pedir-publico/${slug}`).expect(200)).body as PublicMenuDto;
    expect(m.categories[0]!.dishes.map((d) => d.name)).toEqual(['Sopa', 'Jugo']);
    expect(m.zones.map((z) => [z.name, z.feeCents])).toEqual([['Centro', 200]]);
    expect(m).toMatchObject({ envioMinCents: 800, whatsapp: '593991112233', serviceRateBp: 1000 });
    // Una tienda no abre por /pedir (y un restaurante no por /t).
    await http().get(`/api/tienda-publica/${slug}`).expect(404);
  });

  it('valida zona, mínimo y platos; el total es el que cobrará caja', async () => {
    await pedir({}).expect(400);
    await pedir({ zoneId: centro, items: [{ dishId: jugo, quantity: 1 }] }).expect(400);
    await pedir({ zoneId: centro, items: [{ dishId: randomUUID(), quantity: 1 }] }).expect(400);
    envio = (await pedir({ zoneId: centro, reference: 'Edificio azul' }).expect(200))
      .body as PublicWebOrderDto;
    expect(envio).toMatchObject({
      stage: 'RECIBIDO',
      subtotalCents: 1250,
      shippingCents: 200,
      zoneName: 'Centro',
      paid: false,
    });
    expect(envio.items.map((i) => [i.dishName, i.quantity])).toEqual([
      ['Sopa', 2],
      ['Jugo', 1],
    ]);
    // IVA incluido y 10 % de servicio sobre la base: más que la suma de precios.
    expect(envio.totalCents).toBeGreaterThan(1450);

    const rows = await list();
    expect(rows).toHaveLength(1);
    envioId = rows[0]!.id;
    expect(rows[0]).toMatchObject({
      status: 'NUEVO',
      reference: 'Edificio azul',
      orderNumber: null,
    });
    // Otro restaurante no lo ve.
    expect(await list(sb.cashier)).toEqual([]);
    await http().post(`/api/web-orders/${envioId}/advance`).set(bearer(sb.cashier)).expect(404);
  });

  it('al aceptarlo va a cocina como «Para llevar» con el envío en la cuenta', async () => {
    const acc = (
      await http().post(`/api/web-orders/${envioId}/advance`).set(bearer(sa.cashier)).expect(200)
    ).body as WebOrderDto;
    expect(acc).toMatchObject({ status: 'ACEPTADO', stage: 'PREPARANDO' });
    expect(acc.tableName).toMatch(/^Para llevar/);

    const w = await prisma.webOrder.findUniqueOrThrow({ where: { id: envioId } });
    const billing = (
      await http().get(`/api/orders/${w.orderId}/billing`).set(bearer(sa.cashier)).expect(200)
    ).body as BillingOverviewDto;
    expect(billing.totals.totalCents).toBe(envio.totalCents);
    const items = await prisma.orderItem.findMany({ where: { orderId: w.orderId! } });
    const ship = items.find((i) => i.dishName.startsWith('Envío'))!;
    expect(ship).toMatchObject({
      dishName: 'Envío a domicilio · Centro',
      unitPriceCents: 200,
      status: 'ENTREGADO',
    });

    // El plato interno del envío no aparece en el menú ni en la carta online.
    const menu = (await http().get('/api/menu').set(bearer(sa.waiter)).expect(200))
      .body as MenuResponse;
    expect(menu.categories.flatMap((c) => c.dishes.map((d) => d.name))).toEqual(['Sopa', 'Jugo']);
    const dishes = (await http().get('/api/dishes').set(bearer(sa.owner)).expect(200))
      .body as DishDto[];
    expect(dishes.some((d) => d.name === 'Envío a domicilio')).toBe(false);
    const pub = (await http().get(`/api/pedir-publico/${slug}`).expect(200)).body as PublicMenuDto;
    expect(pub.categories).toHaveLength(1);

    // La cocina termina → «Listo».
    const food = items.filter((i) => !i.dishName.startsWith('Envío')).map((i) => i.id);
    await http()
      .post('/api/kds/items/status')
      .set(bearer(sa.cook))
      .send({ itemIds: food, status: 'EN_PREPARACION' })
      .expect(200);
    await http()
      .post('/api/kds/items/status')
      .set(bearer(sa.cook))
      .send({ itemIds: food, status: 'LISTO' })
      .expect(200);
    expect((await list()).find((o) => o.id === envioId)!.stage).toBe('LISTO');
  });

  it('el repartidor del restaurante sale, cobra y entrega; caja lo cobra después', async () => {
    driver = (
      await http()
        .post('/api/users')
        .set(bearer(sa.owner))
        .send({ name: 'Diego Paz', role: 'REPARTIDOR', pin: '4826' })
        .expect(201)
    ).body as UserDto;
    const { deviceToken } = await linkDevice(app, sa.owner, 'Celular Diego');
    driverToken = (
      (await loginPin(app, deviceToken, '4826').expect(200)).body as {
        accessToken: string;
      }
    ).accessToken;

    await http()
      .post(`/api/web-orders/${envioId}/driver`)
      .set(bearer(sa.waiter))
      .send({ driverId: driver.id })
      .expect(200);
    // Pestaña Delivery del restaurante: el pedido aceptado ya tiene repartidor.
    const ov = (await http().get('/api/delivery/overview').set(bearer(sa.waiter)).expect(200))
      .body as DeliveryOverviewDto;
    expect(ov).toMatchObject({ unassigned: 0, onRoad: 0 });
    expect(ov.drivers).toEqual([expect.objectContaining({ name: 'Diego Paz', waiting: 1 })]);
    const mine = (await http().get('/api/delivery/mine').set(bearer(driverToken)).expect(200))
      .body as DeliveryJobDto[];
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      kind: 'RESTAURANTE',
      status: 'ACEPTADO',
      kitchenReady: true,
      reference: 'Edificio azul',
      totalCents: envio.totalCents,
      paid: false,
      collected: false,
    });
    await http().get('/api/web-orders').set(bearer(driverToken)).expect(403);

    await http()
      .post(`/api/delivery/web-orders/${envioId}/depart`)
      .set(bearer(driverToken))
      .expect(200);
    const seen = (await http().get(`/api/pedir-publico/pedido/${envio.trackingToken}`).expect(200))
      .body as PublicWebOrderDto;
    expect(seen).toMatchObject({ stage: 'EN_CAMINO', driverName: 'Diego' });
    // Los platos salieron: ya no figuran «listos por entregar».
    const w = await prisma.webOrder.findUniqueOrThrow({ where: { id: envioId } });
    expect(await prisma.orderItem.count({ where: { orderId: w.orderId!, status: 'LISTO' } })).toBe(
      0,
    );

    await http()
      .post(`/api/delivery/web-orders/${envioId}/deliver`)
      .set(bearer(driverToken))
      .send({})
      .expect(400);
    const done = (
      await http()
        .post(`/api/delivery/web-orders/${envioId}/deliver`)
        .set(bearer(driverToken))
        .send({ collected: true })
        .expect(200)
    ).body as WebOrderDto;
    expect(done).toMatchObject({ status: 'ENTREGADO', collected: true, paid: false });

    // Caja registra el cobro como cualquier pedido para llevar.
    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(sa.cashier))
      .send({ openingCents: 0 })
      .expect(201);
    const bills = (
      await http()
        .post(`/api/orders/${w.orderId}/bills`)
        .set(bearer(sa.cashier))
        .send({ mode: 'NINGUNA' })
        .expect(200)
    ).body as BillingOverviewDto;
    await http()
      .post(`/api/bills/${bills.bills[0]!.id}/pay`)
      .set(bearer(sa.cashier))
      .send({
        customer: { idType: 'CONSUMIDOR_FINAL' },
        payments: [{ method: 'EFECTIVO', amountCents: envio.totalCents }],
      })
      .expect(200);
    const paid = (await http().get(`/api/pedir-publico/pedido/${envio.trackingToken}`).expect(200))
      .body as PublicWebOrderDto;
    expect(paid).toMatchObject({ stage: 'ENTREGADO', paid: true });

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(
      new Date(),
    );
    const rep = (
      await http()
        .get(`/api/reports/delivery?from=${today}&to=${today}`)
        .set(bearer(sa.owner))
        .expect(200)
    ).body as DeliveryReportDto;
    expect(rep.totals).toMatchObject({ orders: 1, delivered: 1, domicilio: 1 });
    expect(rep.byZone).toEqual([expect.objectContaining({ zone: 'Centro', orders: 1 })]);
    expect(rep.byDriver).toEqual([expect.objectContaining({ name: 'Diego Paz', deliveries: 1 })]);
    expect(rep.share.onlineCents).toBe(envio.totalCents);
    expect(rep.times.acceptMinutes).not.toBeNull();
    expect(rep.times.prepMinutes).not.toBeNull();
  });

  it('retiro en el local; cancelar antes y después de aceptar', async () => {
    const retiro = (
      await pedir({ delivery: 'RETIRO', phone: '0981111111', address: null }).expect(200)
    ).body as PublicWebOrderDto;
    expect(retiro).toMatchObject({ shippingCents: 0, zoneName: null });
    const id = (await list()).find((o) => o.number === retiro.number)!.id;
    await http()
      .post(`/api/web-orders/${id}/driver`)
      .set(bearer(sa.cashier))
      .send({ driverId: driver.id })
      .expect(400);
    await http().post(`/api/web-orders/${id}/advance`).set(bearer(sa.cashier)).expect(200);
    // Aceptado y sin empezar en cocina: el mesero puede cancelarlo; se libera la mesa.
    const c = (
      await http()
        .post(`/api/web-orders/${id}/cancel`)
        .set(bearer(sa.waiter))
        .send({ reason: 'El cliente llamó para cancelar' })
        .expect(200)
    ).body as WebOrderDto;
    expect(c.status).toBe('CANCELADO');
    const w = await prisma.webOrder.findUniqueOrThrow({
      where: { id },
      include: { order: true },
    });
    expect(w.order!.status).toBe('CERRADO');
    const pub = (await http().get(`/api/pedir-publico/pedido/${retiro.trackingToken}`).expect(200))
      .body as PublicWebOrderDto;
    expect(pub).toMatchObject({
      stage: 'CANCELADO',
      cancelReason: 'El cliente llamó para cancelar',
    });

    const otro = (await pedir({ delivery: 'RETIRO', phone: '0982222222' }).expect(200))
      .body as PublicWebOrderDto;
    const id2 = (await list()).find((o) => o.number === otro.number)!.id;
    await http()
      .post(`/api/web-orders/${id2}/cancel`)
      .set(bearer(sa.cashier))
      .send({ reason: 'Sin gas' })
      .expect(200);
    await http().post(`/api/web-orders/${id2}/advance`).set(bearer(sa.cashier)).expect(409);
    expect(
      (await http().get('/api/web-orders/resumen').set(bearer(sa.cashier)).expect(200)).body,
    ).toMatchObject({ enabled: true, nuevos: 0, abiertos: 0 });
  });
});
