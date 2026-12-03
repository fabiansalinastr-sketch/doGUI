import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type DeliveryJobDto,
  type DeliveryZoneDto,
  type DriverDto,
  type ProductDto,
  type PublicStoreDto,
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

describe('Delivery: zonas, repartidores y entregas (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  let slug = '';
  let variantId = '';
  let norte: DeliveryZoneDto;
  let centro: DeliveryZoneDto;
  let carlos: UserDto;
  let carlosToken = '';
  let pedroToken = '';
  let driverB = '';
  let envio: PublicStoreOrderDto;
  let envioId = '';
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());

  const pedir = (body: object) =>
    http()
      .post(`/api/tienda-publica/${slug}/pedidos`)
      .send({
        clientId: randomUUID(),
        privacyAccepted: true,
        delivery: 'ENVIO',
        payment: 'AL_RECIBIR',
        customerName: 'Ana Ruiz',
        phone: '0987654321',
        address: 'Cdla. Kennedy, Mz 4 villa 12',
        items: [{ variantId, quantity: 1 }],
        ...body,
      });

  async function driver(r: TestRestaurant, owner: string, name: string, pin: string) {
    const u = (
      await http()
        .post('/api/users')
        .set(bearer(owner))
        .send({ name, role: 'REPARTIDOR', pin })
        .expect(201)
    ).body as UserDto;
    const { deviceToken } = await linkDevice(app, owner, `Celular ${name} ${r.name}`);
    const token = (
      (await loginPin(app, deviceToken, pin).expect(200)).body as {
        accessToken: string;
      }
    ).accessToken;
    return { u, token };
  }

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'delA');
    b = await createTestRestaurant(prisma, 'delB');
    await prisma.restaurant.updateMany({
      where: { id: { in: [a.id, b.id] } },
      data: { businessType: 'TIENDA' },
    });
    slug = (await prisma.restaurant.findUniqueOrThrow({ where: { id: a.id } })).slug;
    sa = await sessionsFor(app, a);
    sb = await sessionsFor(app, b);
    const p = (
      await http()
        .post('/api/products')
        .set(bearer(sa.owner))
        .send({ name: 'Jean slim', priceCents: 2000, sizes: [], colors: [] })
        .expect(201)
    ).body as ProductDto;
    variantId = p.variants[0]!.id;
    await http()
      .post('/api/stock/entries')
      .set(bearer(sa.owner))
      .send({ lines: [{ variantId, quantity: 20, unitCostCents: 1000 }] })
      .expect(200);
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({ online: true, envio: true, envioCents: 300 })
      .expect(200);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('el dueño crea zonas con su costo; la caja no', async () => {
    await http()
      .post('/api/delivery-zones')
      .set(bearer(sa.cashier))
      .send({ name: 'Norte', feeCents: 350 })
      .expect(403);
    norte = (
      await http()
        .post('/api/delivery-zones')
        .set(bearer(sa.owner))
        .send({ name: 'Norte', feeCents: 350, sortOrder: 2 })
        .expect(201)
    ).body as DeliveryZoneDto;
    centro = (
      await http()
        .post('/api/delivery-zones')
        .set(bearer(sa.owner))
        .send({ name: 'Centro', feeCents: 200, sortOrder: 1 })
        .expect(201)
    ).body as DeliveryZoneDto;
    await http()
      .post('/api/delivery-zones')
      .set(bearer(sa.owner))
      .send({ name: 'Norte', feeCents: 100 })
      .expect(409);
    await http()
      .post('/api/delivery-zones')
      .set(bearer(sa.owner))
      .send({ name: 'X', feeCents: -1 })
      .expect(400);
    // Otra tienda no ve ni toca estas zonas.
    expect(
      (await http().get('/api/delivery-zones').set(bearer(sb.owner)).expect(200)).body,
    ).toEqual([]);
    await http()
      .patch(`/api/delivery-zones/${norte.id}`)
      .set(bearer(sb.owner))
      .send({ feeCents: 0 })
      .expect(404);
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({ envioMinCents: 1500, envioGratisDesdeCents: 6000 })
      .expect(200);
  });

  it('el catálogo muestra las zonas, el mínimo y el envío gratis', async () => {
    const c = (await http().get(`/api/tienda-publica/${slug}`).expect(200)).body as PublicStoreDto;
    expect(c.zones.map((z) => [z.name, z.feeCents])).toEqual([
      ['Centro', 200],
      ['Norte', 350],
    ]);
    expect(c).toMatchObject({ envioMinCents: 1500, envioGratisDesdeCents: 6000 });
  });

  it('el envío exige zona y mínimo; cobra la zona o nada desde el monto de envío gratis', async () => {
    await pedir({}).expect(400);
    await pedir({ zoneId: randomUUID() }).expect(400);
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({ envioMinCents: 2500 })
      .expect(200);
    const low = await pedir({ zoneId: norte.id }).expect(400);
    expect((low.body as { message: string }).message).toContain('$5,00');
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({ envioMinCents: 1500 })
      .expect(200);

    envio = (
      await pedir({ zoneId: norte.id, reference: 'Casa verde, junto a la farmacia' }).expect(200)
    ).body as PublicStoreOrderDto;
    expect(envio).toMatchObject({ shippingCents: 350, totalCents: 2350, zoneName: 'Norte' });

    const gratis = (
      await pedir({
        zoneId: centro.id,
        phone: '0981111111',
        items: [{ variantId, quantity: 3 }],
      }).expect(200)
    ).body as PublicStoreOrderDto;
    expect(gratis).toMatchObject({ shippingCents: 0, totalCents: 6000 });

    // Retiro en la tienda: sin zona ni costo.
    const retiro = (await pedir({ delivery: 'RETIRO', phone: '0982222222' }).expect(200))
      .body as PublicStoreOrderDto;
    expect(retiro).toMatchObject({ shippingCents: 0, zoneName: null });

    const list = (await http().get('/api/store-orders').set(bearer(sa.cashier)).expect(200))
      .body as StoreOrderDto[];
    const row = list.find((o) => o.number === envio.number)!;
    envioId = row.id;
    expect(row).toMatchObject({
      zoneName: 'Norte',
      reference: 'Casa verde, junto a la farmacia',
      driverId: null,
    });
  });

  it('la caja asigna un repartidor activo de su tienda a un pedido con envío', async () => {
    const c = await driver(a, sa.owner, 'Carlos Mena', '4826');
    carlos = c.u;
    carlosToken = c.token;
    pedroToken = (await driver(a, sa.owner, 'Pedro Vera', '6173')).token;
    driverB = (await driver(b, sb.owner, 'Luis B', '4826')).u.id;

    const drivers = (await http().get('/api/delivery/drivers').set(bearer(sa.cashier)).expect(200))
      .body as DriverDto[];
    expect(drivers.map((d) => d.name)).toEqual(['Carlos Mena', 'Pedro Vera']);
    await http().get('/api/delivery/drivers').set(bearer(carlosToken)).expect(403);

    // Ni un usuario que no es repartidor, ni uno de otra tienda.
    await http()
      .post(`/api/store-orders/${envioId}/driver`)
      .set(bearer(sa.cashier))
      .send({ driverId: a.waiter.id })
      .expect(400);
    await http()
      .post(`/api/store-orders/${envioId}/driver`)
      .set(bearer(sa.cashier))
      .send({ driverId: driverB })
      .expect(400);
    const o = (
      await http()
        .post(`/api/store-orders/${envioId}/driver`)
        .set(bearer(sa.cashier))
        .send({ driverId: carlos.id })
        .expect(200)
    ).body as StoreOrderDto;
    expect(o).toMatchObject({ driverId: carlos.id, driverName: 'Carlos Mena' });
  });

  it('el repartidor ve solo sus entregas confirmadas y no la gestión de la tienda', async () => {
    // Sin confirmar todavía no sale en su lista.
    expect(
      (await http().get('/api/delivery/mine').set(bearer(carlosToken)).expect(200)).body,
    ).toEqual([]);
    await http().post(`/api/store-orders/${envioId}/advance`).set(bearer(sa.cashier)).expect(200);
    const mine = (await http().get('/api/delivery/mine').set(bearer(carlosToken)).expect(200))
      .body as DeliveryJobDto[];
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      number: envio.number,
      status: 'CONFIRMADO',
      address: 'Cdla. Kennedy, Mz 4 villa 12',
      reference: 'Casa verde, junto a la farmacia',
      zoneName: 'Norte',
      payment: 'AL_RECIBIR',
      paid: false,
      totalCents: 2350,
      items: [{ name: 'Jean slim', quantity: 1 }],
    });
    expect(
      (await http().get('/api/delivery/mine').set(bearer(pedroToken)).expect(200)).body,
    ).toEqual([]);
    await http().get('/api/store-orders').set(bearer(carlosToken)).expect(403);
    await http().post(`/api/store-orders/${envioId}/advance`).set(bearer(carlosToken)).expect(403);
  });

  it('sale con el pedido y lo entrega cobrado; el cliente ve quién lo lleva', async () => {
    await http()
      .post(`/api/delivery/store-orders/${envioId}/depart`)
      .set(bearer(pedroToken))
      .expect(403);
    await http()
      .post(`/api/delivery/store-orders/${envioId}/depart`)
      .set(bearer(sb.owner))
      .expect(404);
    await http()
      .post(`/api/delivery/store-orders/${envioId}/deliver`)
      .set(bearer(carlosToken))
      .send({ collected: true })
      .expect(409);
    const out = (
      await http()
        .post(`/api/delivery/store-orders/${envioId}/depart`)
        .set(bearer(carlosToken))
        .expect(200)
    ).body as StoreOrderDto;
    expect(out.status).toBe('ENVIADO');
    expect(out.departedAt).not.toBeNull();
    await http()
      .post(`/api/delivery/store-orders/${envioId}/depart`)
      .set(bearer(carlosToken))
      .expect(409);

    const seen = (await http().get(`/api/tienda-publica/pedido/${envio.trackingToken}`).expect(200))
      .body as PublicStoreOrderDto;
    expect(seen).toMatchObject({ status: 'ENVIADO', driverName: 'Carlos' });

    // Paga al recibir: no se entrega sin cobrar.
    await http()
      .post(`/api/delivery/store-orders/${envioId}/deliver`)
      .set(bearer(carlosToken))
      .send({})
      .expect(400);
    const done = (
      await http()
        .post(`/api/delivery/store-orders/${envioId}/deliver`)
        .set(bearer(carlosToken))
        .send({ collected: true })
        .expect(200)
    ).body as StoreOrderDto;
    // El repartidor cobró: queda pendiente registrarlo en caja.
    expect(done).toMatchObject({ status: 'ENTREGADO', paid: false, collected: true });
    expect(done.deliveredAt).not.toBeNull();
    expect(
      (await http().get('/api/delivery/mine').set(bearer(carlosToken)).expect(200)).body,
    ).toEqual([]);
  });

  it('sin repartidor, la caja se lo asigna a sí misma («Lo llevo yo») y lo entrega', async () => {
    const otro = (
      await pedir({
        zoneId: centro.id,
        phone: '0983333333',
        items: [{ variantId, quantity: 1 }],
      }).expect(200)
    ).body as PublicStoreOrderDto;
    const id = (
      (await http().get('/api/store-orders').set(bearer(sa.cashier)).expect(200))
        .body as StoreOrderDto[]
    ).find((o) => o.number === otro.number)!.id;
    // Asignárselo a otro usuario que no es repartidor sigue sin poderse; a sí mismo, sí.
    await http()
      .post(`/api/store-orders/${id}/driver`)
      .set(bearer(sa.cashier))
      .send({ driverId: a.waiter.id })
      .expect(400);
    const mine = (
      await http()
        .post(`/api/store-orders/${id}/driver`)
        .set(bearer(sa.cashier))
        .send({ driverId: a.cashier.id })
        .expect(200)
    ).body as StoreOrderDto;
    expect(mine.driverId).toBe(a.cashier.id);
    await http().post(`/api/store-orders/${id}/advance`).set(bearer(sa.cashier)).expect(200);

    const jobs = (await http().get('/api/delivery/mine').set(bearer(sa.cashier)).expect(200))
      .body as DeliveryJobDto[];
    expect(jobs.map((j) => j.id)).toEqual([id]);
    // El mesero no ve ni mueve la entrega de la caja.
    expect(
      (await http().get('/api/delivery/mine').set(bearer(sa.waiter)).expect(200)).body,
    ).toEqual([]);
    await http().post(`/api/delivery/store-orders/${id}/depart`).set(bearer(sa.waiter)).expect(403);

    await http()
      .post(`/api/delivery/store-orders/${id}/depart`)
      .set(bearer(sa.cashier))
      .expect(200);
    const ov = (await http().get('/api/delivery/overview').set(bearer(sa.cashier)).expect(200))
      .body as { drivers: { id: string; onRoad: number }[] };
    expect(ov.drivers.find((d) => d.id === a.cashier.id)).toMatchObject({ onRoad: 1 });
    const done = (
      await http()
        .post(`/api/delivery/store-orders/${id}/deliver`)
        .set(bearer(sa.cashier))
        .send({ collected: true })
        .expect(200)
    ).body as StoreOrderDto;
    expect(done).toMatchObject({ status: 'ENTREGADO', collected: true });
  });

  it('borrar una zona no cambia los pedidos; un repartidor con entregas no se borra', async () => {
    await http().delete(`/api/delivery-zones/${norte.id}`).set(bearer(sa.owner)).expect(204);
    const row = (
      (await http().get('/api/store-orders?todos=1').set(bearer(sa.cashier)).expect(200))
        .body as StoreOrderDto[]
    ).find((o) => o.id === envioId)!;
    expect(row.zoneName).toBe('Norte');
    const del = await http().delete(`/api/users/${carlos.id}`).set(bearer(sa.owner)).expect(200);
    expect((del.body as { result: string }).result).toBe('OCULTO');
    expect(
      (await http().get('/api/delivery/drivers').set(bearer(sa.cashier)).expect(200)).body,
    ).toHaveLength(1);
  });
});
