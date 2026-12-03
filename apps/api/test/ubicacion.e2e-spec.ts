import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type DeliveryJobDto,
  type ProductDto,
  type PublicStoreOrderDto,
  type StoreOrderDto,
  type UserDto,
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

describe('Delivery: ubicación del repartidor en vivo (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let sa: Sessions;
  let slug = '';
  let driver: UserDto;
  let token = '';
  let other = '';
  let order: PublicStoreOrderDto;
  let orderId = '';
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const send = (t: string, body: object) =>
    http().post('/api/delivery/location').set(bearer(t)).send(body);
  const track = async () =>
    (await http().get(`/api/tienda-publica/pedido/${order.trackingToken}`).expect(200))
      .body as PublicStoreOrderDto;

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'gpsA');
    await prisma.restaurant.update({ where: { id: a.id }, data: { businessType: 'TIENDA' } });
    slug = (await prisma.restaurant.findUniqueOrThrow({ where: { id: a.id } })).slug;
    sa = await sessionsFor(app, a);
    const p = (
      await http()
        .post('/api/products')
        .set(bearer(sa.owner))
        .send({ name: 'Gorra', priceCents: 1500, sizes: [], colors: [] })
        .expect(201)
    ).body as ProductDto;
    await http()
      .post('/api/stock/entries')
      .set(bearer(sa.owner))
      .send({ lines: [{ variantId: p.variants[0]!.id, quantity: 5, unitCostCents: 500 }] })
      .expect(200);
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({ online: true, envio: true, envioCents: 200 })
      .expect(200);
    const mk = async (name: string, pin: string) => {
      const u = (
        await http()
          .post('/api/users')
          .set(bearer(sa.owner))
          .send({ name, role: 'REPARTIDOR', pin })
          .expect(201)
      ).body as UserDto;
      const { deviceToken } = await linkDevice(app, sa.owner, `Celular ${name}`);
      const t = (
        (await loginPin(app, deviceToken, pin).expect(200)).body as {
          accessToken: string;
        }
      ).accessToken;
      return { u, t };
    };
    const d = await mk('Rosa Mite', '4826');
    driver = d.u;
    token = d.t;
    other = (await mk('Luis Paz', '6173')).t;

    order = (
      await http()
        .post(`/api/tienda-publica/${slug}/pedidos`)
        .send({
          clientId: randomUUID(),
          delivery: 'ENVIO',
          payment: 'TRANSFERENCIA',
          customerName: 'Ana Ruiz',
          phone: '0987654321',
          address: 'Urdesa, calle 5',
          privacyAccepted: true,
          lat: -2.1712,
          lng: -79.9224,
          items: [{ variantId: p.variants[0]!.id, quantity: 1 }],
        })
        .expect(200)
    ).body as PublicStoreOrderDto;
    orderId = (
      (await http().get('/api/store-orders').set(bearer(sa.cashier)).expect(200))
        .body as StoreOrderDto[]
    )[0]!.id;
    await http()
      .post(`/api/store-orders/${orderId}/driver`)
      .set(bearer(sa.cashier))
      .send({ driverId: driver.id })
      .expect(200);
    await http().post(`/api/store-orders/${orderId}/advance`).set(bearer(sa.cashier)).expect(200);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('el cliente puede compartir su punto de entrega; el repartidor lo recibe', async () => {
    expect(order.destination).toEqual({ lat: -2.1712, lng: -79.9224 });
    const jobs = (await http().get('/api/delivery/mine').set(bearer(token)).expect(200))
      .body as DeliveryJobDto[];
    expect(jobs[0]!.destination).toEqual({ lat: -2.1712, lng: -79.9224 });
  });

  it('sin pedidos en camino no se guarda la ubicación', async () => {
    const r = await send(token, { lat: -2.17, lng: -79.9 }).expect(200);
    expect(r.body).toEqual({ sharing: false });
    expect(await prisma.driverLocation.count({ where: { userId: driver.id } })).toBe(0);
    await send(token, { lat: 120, lng: 0 }).expect(400);
    // La caja puede llevar pedidos («Lo llevo yo»), pero sin uno en camino no se guarda nada.
    expect((await send(sa.cashier, { lat: -2.17, lng: -79.9 }).expect(200)).body).toEqual({
      sharing: false,
    });
  });

  it('en camino: el cliente ve dónde va; otro repartidor no comparte nada', async () => {
    await http()
      .post(`/api/delivery/store-orders/${orderId}/depart`)
      .set(bearer(token))
      .expect(200);
    expect((await track()).driverLocation).toBeNull();
    const r = await send(token, { lat: -2.165, lng: -79.91, accuracy: 12, heading: 90 }).expect(
      200,
    );
    expect(r.body).toEqual({ sharing: true });
    await send(token, { lat: -2.168, lng: -79.915, accuracy: 8 }).expect(200);
    // Solo la última ubicación, sin historial.
    expect(await prisma.driverLocation.count({ where: { userId: driver.id } })).toBe(1);
    const t = await track();
    expect(t.driverLocation).toMatchObject({ lat: -2.168, lng: -79.915, accuracy: 8 });
    expect((await send(other, { lat: -2.1, lng: -79.9 }).expect(200)).body).toEqual({
      sharing: false,
    });

    // Una ubicación vieja (el celular dejó de enviar) no se muestra.
    await prisma.driverLocation.updateMany({
      where: { userId: driver.id },
      data: { updatedAt: new Date(Date.now() - 20 * 60_000) },
    });
    expect((await track()).driverLocation).toBeNull();
    await send(token, { lat: -2.169, lng: -79.917 }).expect(200);
    expect((await track()).driverLocation).not.toBeNull();
  });

  it('al entregar se borra su ubicación y el cliente deja de verla', async () => {
    await http()
      .post(`/api/delivery/store-orders/${orderId}/deliver`)
      .set(bearer(token))
      .send({})
      .expect(200);
    expect(await prisma.driverLocation.count({ where: { userId: driver.id } })).toBe(0);
    const t = await track();
    expect(t.status).toBe('ENTREGADO');
    expect(t.driverLocation).toBeNull();
  });
});
