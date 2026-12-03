import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type ProductDto,
  type PublicStoreOrderDto,
  type PublicWebOrderDto,
  type StoreOrderDto,
  type WebOrderDto,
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

/** PNG válido de 1×1 (lo que importa es la cabecera: la API revisa el tipo real). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('Comprobante de transferencia en pedidos online (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let tienda: TestRestaurant;
  let resto: TestRestaurant;
  let st: Sessions;
  let sr: Sessions;
  let storeSlug = '';
  let restoSlug = '';
  let variantId = '';
  let dishId = '';
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const subir = (path: string, file: Buffer = PNG) =>
    http()
      .post(path)
      .attach('foto', file, { filename: 'comprobante.png', contentType: 'image/png' });

  const pedirTienda = (payment: string) =>
    http()
      .post(`/api/tienda-publica/${storeSlug}/pedidos`)
      .send({
        clientId: randomUUID(),
        privacyAccepted: true,
        delivery: 'RETIRO',
        payment,
        customerName: 'Ana Ruiz',
        phone: '0987654321',
        items: [{ variantId, quantity: 1 }],
      })
      .expect(200)
      .then((r) => r.body as PublicStoreOrderDto);

  beforeAll(async () => {
    app = await bootApp();
    tienda = await createTestRestaurant(prisma, 'compT');
    resto = await createTestRestaurant(prisma, 'compR');
    await prisma.restaurant.update({ where: { id: tienda.id }, data: { businessType: 'TIENDA' } });
    storeSlug = (await prisma.restaurant.findUniqueOrThrow({ where: { id: tienda.id } })).slug;
    restoSlug = (await prisma.restaurant.findUniqueOrThrow({ where: { id: resto.id } })).slug;
    st = await sessionsFor(app, tienda);
    sr = await sessionsFor(app, resto);

    const p = (
      await http()
        .post('/api/products')
        .set(bearer(st.owner))
        .send({ name: 'Jean slim', priceCents: 2000, sizes: [], colors: [] })
        .expect(201)
    ).body as ProductDto;
    variantId = p.variants[0]!.id;
    await http()
      .post('/api/stock/entries')
      .set(bearer(st.owner))
      .send({ lines: [{ variantId, quantity: 10, unitCostCents: 1000 }] })
      .expect(200);
    await http()
      .patch('/api/store-online')
      .set(bearer(st.owner))
      .send({ online: true, retiro: true })
      .expect(200);

    const post = (path: string, body: object) =>
      http()
        .post(path)
        .set(bearer(sr.owner))
        .send(body)
        .expect(201)
        .then((r) => r.body.id as string);
    const station = await post('/api/stations', { name: 'Cocina' });
    const cat = await post('/api/categories', { name: 'Platos' });
    dishId = await post('/api/dishes', {
      name: 'Sopa',
      stationId: station,
      categoryId: cat,
      priceCents: 900,
    });
    await http()
      .patch('/api/store-online')
      .set(bearer(sr.owner))
      .send({ online: true, retiro: true })
      .expect(200);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [tienda.id, resto.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('tienda: el cliente adjunta el comprobante y la caja lo ve; el mesero no', async () => {
    const o = await pedirTienda('TRANSFERENCIA');
    expect(o.proofAt).toBeNull();
    const path = `/api/tienda-publica/pedido/${o.trackingToken}/comprobante`;

    // Solo imágenes de verdad.
    await subir(path, Buffer.from('no es una foto')).expect(400);
    await http().post(path).expect(400);
    await subir('/api/tienda-publica/pedido/no-existe/comprobante').expect(404);

    const seen = (await subir(path).expect(200)).body as PublicStoreOrderDto;
    expect(seen.proofAt).not.toBeNull();

    const row = (
      (await http().get('/api/store-orders').set(bearer(st.cashier)).expect(200))
        .body as StoreOrderDto[]
    ).find((x) => x.number === o.number)!;
    expect(row.proofMediaId).not.toBeNull();
    const first = row.proofMediaId!;
    const img = await http().get(`/api/media/comprobantes/${first}`).set(bearer(st.cashier));
    expect(img.status).toBe(200);
    expect(img.headers['cache-control']).toContain('no-store');
    // Privada: ni el mesero, ni sin sesión, ni por la ruta pública de fotos.
    await http().get(`/api/media/comprobantes/${first}`).set(bearer(st.waiter)).expect(403);
    await http().get(`/api/media/comprobantes/${first}`).expect(401);
    await http().get(`/api/media/${first}`).expect(404);

    // Cambiarla borra la anterior.
    await subir(path).expect(200);
    const again = (
      (await http().get('/api/store-orders').set(bearer(st.cashier)).expect(200))
        .body as StoreOrderDto[]
    ).find((x) => x.number === o.number)!;
    expect(again.proofMediaId).not.toBe(first);
    expect(await prisma.mediaFile.count({ where: { id: first } })).toBe(0);

    // Cancelado: ya no se adjunta.
    await http()
      .post(`/api/store-orders/${row.id}/cancel`)
      .set(bearer(st.cashier))
      .send({ reason: 'Prueba' })
      .expect(200);
    await subir(path).expect(409);
  });

  it('tienda: si paga al retirar no hay comprobante que adjuntar', async () => {
    const o = await pedirTienda('AL_RECIBIR');
    await subir(`/api/tienda-publica/pedido/${o.trackingToken}/comprobante`).expect(400);
  });

  it('restaurante: el cliente adjunta el comprobante de su pedido online', async () => {
    const o = (
      await http()
        .post(`/api/pedir-publico/${restoSlug}/pedidos`)
        .send({
          clientId: randomUUID(),
          privacyAccepted: true,
          delivery: 'RETIRO',
          payment: 'TRANSFERENCIA',
          customerName: 'Luis Vera',
          phone: '0981234567',
          items: [{ dishId, quantity: 1 }],
        })
        .expect(200)
    ).body as PublicWebOrderDto;
    // El seguimiento trae el juego de la espera con el estilo de la carta (sin fotos: dibujos).
    expect(o.game).toMatchObject({ photos: [], style: expect.any(String) });
    const seen = (
      await subir(`/api/pedir-publico/pedido/${o.trackingToken}/comprobante`).expect(200)
    ).body as PublicWebOrderDto;
    expect(seen.proofAt).not.toBeNull();
    const row = (
      (await http().get('/api/web-orders').set(bearer(sr.cashier)).expect(200))
        .body as WebOrderDto[]
    ).find((x) => x.number === o.number)!;
    expect(row.proofMediaId).not.toBeNull();
    await http()
      .get(`/api/media/comprobantes/${row.proofMediaId}`)
      .set(bearer(sr.cashier))
      .expect(200);
    // Otro negocio no la ve.
    await http()
      .get(`/api/media/comprobantes/${row.proofMediaId}`)
      .set(bearer(st.cashier))
      .expect(404);
  });
});
