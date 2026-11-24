import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type KardexDto,
  type ProductDto,
  type PublicStoreDto,
  type PublicStoreOrderDto,
  type StoreOrderDto,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

type Sessions = Awaited<ReturnType<typeof sessionsFor>>;

describe('Tienda online: catálogo por QR y pedidos (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  let slug = '';
  let polo: ProductDto;
  let order: PublicStoreOrderDto;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());

  const pedir = (body: object) =>
    http()
      .post(`/api/tienda-publica/${slug}/pedidos`)
      .send({
        clientId: randomUUID(),
        privacyAccepted: true,
        delivery: 'RETIRO',
        payment: 'TRANSFERENCIA',
        customerName: 'María López',
        phone: '0991234567',
        ...body,
      });

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'webA');
    b = await createTestRestaurant(prisma, 'webB');
    await prisma.restaurant.updateMany({
      where: { id: { in: [a.id, b.id] } },
      data: { businessType: 'TIENDA' },
    });
    slug = (await prisma.restaurant.findUniqueOrThrow({ where: { id: a.id } })).slug;
    sa = await sessionsFor(app, a);
    sb = await sessionsFor(app, b);
    polo = (
      await http()
        .post('/api/products')
        .set(bearer(sa.owner))
        .send({ name: 'Polo piqué', priceCents: 1800, sizes: ['S', 'M'], colors: ['Blanco'] })
        .expect(201)
    ).body as ProductDto;
    // Un producto oculto en la tienda online.
    await http()
      .post('/api/products')
      .set(bearer(sa.owner))
      .send({ name: 'Muestra interna', priceCents: 100, sizes: [], colors: [], online: false })
      .expect(201);
    await http()
      .post('/api/stock/entries')
      .set(bearer(sa.owner))
      .send({ lines: [{ variantId: polo.variants[1]!.id, quantity: 3, unitCostCents: 900 }] })
      .expect(200);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('cerrada hasta que el dueño la abre; la abre con sus formas de entrega', async () => {
    await http().get(`/api/tienda-publica/${slug}`).expect(404);
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.cashier))
      .send({ online: true })
      .expect(403);
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({ retiro: false, envio: false })
      .expect(400);
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({
        online: true,
        envio: true,
        envioCents: 300,
        whatsapp: '0991112233',
        pagoInfo: 'Pichincha ahorros 123',
      })
      .expect(200);
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({ whatsapp: '12' })
      .expect(400);
  });

  it('el catálogo muestra solo lo visible, sin stock exacto ni costos', async () => {
    const c = (await http().get(`/api/tienda-publica/${slug}`).expect(200)).body as PublicStoreDto;
    expect(c).toMatchObject({ envio: true, envioCents: 300, whatsapp: '593991112233' });
    expect(c.products.map((p) => p.name)).toEqual(['Polo piqué']);
    expect(c.products[0]!.variants.map((v) => [v.size, v.available, v.few])).toEqual([
      ['S', false, false],
      ['M', true, false],
    ]);
    expect(JSON.stringify(c)).not.toMatch(/stock"|costCents|barcode|restaurantId/);
  });

  it('pedido: valida stock y entrega; un reintento no duplica; se sigue por su enlace', async () => {
    const m = polo.variants[1]!.id;
    const r1 = await pedir({ items: [{ variantId: m, quantity: 5 }] }).expect(409);
    expect(r1.body.message).toMatch(/solo quedan 3/);
    await pedir({ items: [{ variantId: polo.variants[0]!.id, quantity: 1 }] }).expect(409);
    await pedir({ items: [{ variantId: m, quantity: 1 }], delivery: 'ENVIO' }).expect(400);

    const body = {
      clientId: randomUUID(),
      privacyAccepted: true,
      items: [{ variantId: m, quantity: 2 }],
      delivery: 'ENVIO',
      address: 'Av. Siempre Viva 123',
    };
    order = (await pedir(body).expect(200)).body as PublicStoreOrderDto;
    expect(order).toMatchObject({
      number: 1,
      status: 'NUEVO',
      subtotalCents: 3600,
      shippingCents: 300,
      totalCents: 3900,
    });
    const again = (await pedir(body).expect(200)).body as PublicStoreOrderDto;
    expect(again.trackingToken).toBe(order.trackingToken);

    const t = (await http().get(`/api/tienda-publica/pedido/${order.trackingToken}`).expect(200))
      .body as PublicStoreOrderDto;
    expect(t).toMatchObject({
      number: 1,
      status: 'NUEVO',
      store: { pagoInfo: 'Pichincha ahorros 123' },
    });
    await http().get('/api/tienda-publica/pedido/no-existe').expect(404);
  });

  it('confirmar descuenta el stock (kardex); avanzar hasta entregado', async () => {
    const list = (await http().get('/api/store-orders').set(bearer(sa.cashier)).expect(200))
      .body as StoreOrderDto[];
    expect(list).toHaveLength(1);
    const id = list[0]!.id;
    await http().get('/api/store-orders').set(bearer(sa.waiter)).expect(403);

    const c = (
      await http().post(`/api/store-orders/${id}/advance`).set(bearer(sa.cashier)).expect(200)
    ).body as StoreOrderDto;
    expect(c.status).toBe('CONFIRMADO');
    const k = (
      await http().get(`/api/variants/${polo.variants[1]!.id}/kardex`).set(bearer(sa.owner))
    ).body as KardexDto;
    expect(k.variant.stock).toBe(1);
    expect(k.moves[0]).toMatchObject({ kind: 'VENTA', quantity: -2, note: 'Pedido web #1' });

    const e = (
      await http().post(`/api/store-orders/${id}/advance`).set(bearer(sa.cashier)).expect(200)
    ).body as StoreOrderDto;
    expect(e.status).toBe('ENVIADO');
    await http()
      .post(`/api/store-orders/${id}/paid`)
      .set(bearer(sa.cashier))
      .send({ paid: true })
      .expect(200);
    const d = (
      await http().post(`/api/store-orders/${id}/advance`).set(bearer(sa.cashier)).expect(200)
    ).body as StoreOrderDto;
    expect(d).toMatchObject({ status: 'ENTREGADO', paid: true });
    await http().post(`/api/store-orders/${id}/advance`).set(bearer(sa.cashier)).expect(409);
    // Ya no aparece entre los abiertos, sí en todos.
    expect((await http().get('/api/store-orders').set(bearer(sa.cashier))).body).toEqual([]);
    expect(
      ((await http().get('/api/store-orders?todos=1').set(bearer(sa.cashier))).body as unknown[])
        .length,
    ).toBe(1);
  });

  it('cancelar un pedido confirmado devuelve el stock; otra tienda no ve nada', async () => {
    const o = (
      await pedir({ items: [{ variantId: polo.variants[1]!.id, quantity: 1 }] }).expect(200)
    ).body as PublicStoreOrderDto;
    const id = (
      (await http().get('/api/store-orders').set(bearer(sa.cashier))).body as StoreOrderDto[]
    )[0]!.id;
    await http().post(`/api/store-orders/${id}/advance`).set(bearer(sa.cashier)).expect(200);
    await http()
      .post(`/api/store-orders/${id}/cancel`)
      .set(bearer(sa.cashier))
      .send({ reason: 'x' })
      .expect(400);
    await http()
      .post(`/api/store-orders/${id}/cancel`)
      .set(bearer(sa.cashier))
      .send({ reason: 'El cliente no pagó' })
      .expect(200);
    const k = (
      await http().get(`/api/variants/${polo.variants[1]!.id}/kardex`).set(bearer(sa.owner))
    ).body as KardexDto;
    expect(k.variant.stock).toBe(1);
    expect(k.moves[0]).toMatchObject({ kind: 'DEVOLUCION', quantity: 1 });
    const t = (await http().get(`/api/tienda-publica/pedido/${o.trackingToken}`))
      .body as PublicStoreOrderDto;
    expect(t).toMatchObject({ status: 'CANCELADO', cancelReason: 'El cliente no pagó' });

    expect((await http().get('/api/store-orders?todos=1').set(bearer(sb.cashier))).body).toEqual(
      [],
    );
    await http().post(`/api/store-orders/${id}/advance`).set(bearer(sb.cashier)).expect(404);
    // La tienda B (cerrada) no muestra catálogo.
    const slugB = (await prisma.restaurant.findUniqueOrThrow({ where: { id: b.id } })).slug;
    await http().get(`/api/tienda-publica/${slugB}`).expect(404);
  });
});
