import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type CashSessionDto,
  type DeliveryOverviewDto,
  type DeliveryReportDto,
  type ProductDto,
  type PublicStoreOrderDto,
  type SaleDto,
  type StoreOrderDto,
  type UserDto,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { OnlineRetentionService } from '../src/cash/online-retention.service';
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

describe('Tienda: cobrar en caja los pedidos online y limpieza a los 60 días (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let sa: Sessions;
  let slug = '';
  let variantId = '';
  let driver: UserDto;
  let driverToken = '';
  let order: PublicStoreOrderDto;
  let orderId = '';
  let sale: SaleDto;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const row = async () =>
    (
      (await http().get('/api/store-orders?todos=1').set(bearer(sa.cashier)).expect(200))
        .body as StoreOrderDto[]
    ).find((o) => o.id === orderId)!;
  const stock = async () =>
    (await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).stock;
  const current = async () =>
    (await http().get('/api/cash-sessions/current').set(bearer(sa.cashier)).expect(200))
      .body as CashSessionDto;

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'cobroA');
    await prisma.restaurant.update({ where: { id: a.id }, data: { businessType: 'TIENDA' } });
    slug = (await prisma.restaurant.findUniqueOrThrow({ where: { id: a.id } })).slug;
    sa = await sessionsFor(app, a);
    const p = (
      await http()
        .post('/api/products')
        .set(bearer(sa.owner))
        .send({ name: 'Gorra', priceCents: 1000, sizes: [], colors: [] })
        .expect(201)
    ).body as ProductDto;
    variantId = p.variants[0]!.id;
    await http()
      .post('/api/stock/entries')
      .set(bearer(sa.owner))
      .send({ lines: [{ variantId, quantity: 5, unitCostCents: 400 }] })
      .expect(200);
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({ online: true, envio: true, envioCents: 200 })
      .expect(200);
    driver = (
      await http()
        .post('/api/users')
        .set(bearer(sa.owner))
        .send({ name: 'Rosa Mite', role: 'REPARTIDOR', pin: '4826' })
        .expect(201)
    ).body as UserDto;
    const { deviceToken } = await linkDevice(app, sa.owner, 'Celular Rosa');
    driverToken = (
      (await loginPin(app, deviceToken, '4826').expect(200)).body as {
        accessToken: string;
      }
    ).accessToken;

    order = (
      await http()
        .post(`/api/tienda-publica/${slug}/pedidos`)
        .send({
          clientId: randomUUID(),
          delivery: 'ENVIO',
          payment: 'AL_RECIBIR',
          privacyAccepted: true,
          customerName: 'Ana Ruiz',
          phone: '0987654321',
          address: 'Urdesa, calle 5',
          items: [{ variantId, quantity: 2 }],
        })
        .expect(200)
    ).body as PublicStoreOrderDto;
    orderId = (
      (await http().get('/api/store-orders').set(bearer(sa.cashier)).expect(200))
        .body as StoreOrderDto[]
    )[0]!.id;
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('no se cobra sin confirmar; el repartidor cobra y caja lo ve pendiente', async () => {
    await http()
      .post(`/api/store-orders/${orderId}/charge`)
      .set(bearer(sa.cashier))
      .send({ clientId: randomUUID(), customer: { idType: 'CONSUMIDOR_FINAL' }, payments: [] })
      .expect(409);
    await http()
      .post(`/api/store-orders/${orderId}/driver`)
      .set(bearer(sa.cashier))
      .send({ driverId: driver.id })
      .expect(200);
    await http().post(`/api/store-orders/${orderId}/advance`).set(bearer(sa.cashier)).expect(200);
    expect(await stock()).toBe(3);
    await http()
      .post(`/api/delivery/store-orders/${orderId}/depart`)
      .set(bearer(driverToken))
      .expect(200);
    await http()
      .post(`/api/delivery/store-orders/${orderId}/deliver`)
      .set(bearer(driverToken))
      .send({ collected: true })
      .expect(200);
    const r = await row();
    expect(r).toMatchObject({ paid: false, collected: true, saleId: null, chargeTotalCents: 2200 });
    // Entregado pero sin cobrar: sigue entre los pendientes de la tienda.
    const open = (await http().get('/api/store-orders').set(bearer(sa.cashier)).expect(200))
      .body as StoreOrderDto[];
    expect(open.map((o) => o.id)).toContain(orderId);

    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(sa.cashier))
      .send({ openingCents: 0 })
      .expect(201);
    expect((await current()).driversPending).toEqual([
      { driverName: 'Rosa Mite', orders: 1, totalCents: 2200 },
    ]);

    // Pestaña Delivery: el resumen del reparto.
    const ov = (await http().get('/api/delivery/overview').set(bearer(sa.cashier)).expect(200))
      .body as DeliveryOverviewDto;
    expect(ov).toMatchObject({
      onlineEnabled: true,
      envioEnabled: true,
      unassigned: 0,
      onRoad: 0,
      deliveredToday: 1,
      pendingCashCents: 2200,
    });
    expect(ov.drivers).toEqual([
      {
        id: driver.id,
        name: 'Rosa Mite',
        waiting: 0,
        onRoad: 0,
        deliveredToday: 1,
        pendingCashCents: 2200,
        locationAgeSec: null,
      },
    ]);
    await http().get('/api/delivery/overview').set(bearer(sa.cook)).expect(403);
  });

  it('cobrar en caja crea la venta con el envío, sin volver a descontar el stock', async () => {
    const pay = (amount: number) =>
      http()
        .post(`/api/store-orders/${orderId}/charge`)
        .set(bearer(sa.cashier))
        .send({
          clientId: randomUUID(),
          customer: { idType: 'CONSUMIDOR_FINAL' },
          payments: [{ method: 'EFECTIVO', amountCents: amount }],
        });
    await pay(2000).expect(400);
    sale = ((await pay(2200).expect(200)).body as { sale: SaleDto }).sale;
    expect(sale.totalCents).toBe(2200);
    expect(sale.items.map((i) => [i.productName, i.quantity, i.unitPriceCents])).toEqual([
      ['Gorra', 2, 1000],
      ['Envío a domicilio', 1, 200],
    ]);
    expect(await stock()).toBe(3);
    expect(await row()).toMatchObject({ paid: true, saleId: sale.id, saleNumber: sale.number });
    expect((await current()).driversPending).toEqual([]);
    expect((await current()).totalsByMethod.EFECTIVO).toBe(2200);
    // No se cobra dos veces.
    await pay(2200).expect(409);
    const pub = (await http().get(`/api/tienda-publica/pedido/${order.trackingToken}`).expect(200))
      .body as PublicStoreOrderDto;
    expect(pub.paid).toBe(true);

    // Reporte de delivery (solo el dueño).
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(
      new Date(),
    );
    await http()
      .get(`/api/reports/delivery?from=${today}&to=${today}`)
      .set(bearer(sa.cashier))
      .expect(403);
    const rep = (
      await http()
        .get(`/api/reports/delivery?from=${today}&to=${today}`)
        .set(bearer(sa.owner))
        .expect(200)
    ).body as DeliveryReportDto;
    expect(rep.totals).toMatchObject({
      orders: 1,
      delivered: 1,
      domicilio: 1,
      retiro: 0,
      revenueCents: 2200,
      shippingCents: 200,
    });
    expect(rep.share).toEqual({ onlineCents: 2200, totalCents: 2200 });
    expect(rep.byDriver).toEqual([expect.objectContaining({ name: 'Rosa Mite', deliveries: 1 })]);
    expect(rep.times.roadMinutes).not.toBeNull();
    expect(rep.times.acceptMinutes).toBeNull();
  });

  it('anular la venta cancela el pedido y devuelve las prendas una sola vez', async () => {
    await http()
      .post(`/api/sales/${sale.id}/void`)
      .set(bearer(sa.owner))
      .send({ reason: 'Devolvió la gorra', refundMethod: 'EFECTIVO' })
      .expect(200);
    expect(await stock()).toBe(5);
    const r = await row();
    expect(r).toMatchObject({ status: 'CANCELADO', paid: false });
    expect(r.cancelReason).toMatch(/anulada/);
  });

  it('a los 60 días se borran los datos personales del pedido, no los montos', async () => {
    const retention = app.get(OnlineRetentionService);
    expect(await retention.purge()).toMatchObject({ storeOrders: 0 });
    const later = new Date(Date.now() + 61 * 24 * 3600_000);
    const res = await retention.purge(later);
    expect(res.storeOrders).toBeGreaterThanOrEqual(1);
    const o = await prisma.storeOrder.findUniqueOrThrow({ where: { id: orderId } });
    expect(o).toMatchObject({
      customerName: 'Cliente anonimizado',
      phone: 'eliminado',
      address: null,
      totalCents: 2200,
    });
    // Ya anonimizado: no se vuelve a tocar.
    expect((await retention.purge(later)).storeOrders).toBe(0);
  });
});
