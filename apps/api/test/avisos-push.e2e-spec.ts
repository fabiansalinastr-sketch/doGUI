import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { type OrderDto } from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import webpush from 'web-push';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

type Sessions = Awaited<ReturnType<typeof sessionsFor>>;

/** Lo que el servidor intentó enviar: a qué navegador y con qué texto. */
interface Sent {
  endpoint: string;
  msg: { title: string; body: string; url: string; tag?: string };
}

describe('Avisos push al celular (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  const sent: Sent[] = [];
  /** Navegadores que «ya no existen»: el envío responde 410. */
  const gone = new Set<string>();
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const endpoint = (name: string) => `https://push.example.test/${name}-${randomUUID()}`;
  const keys = {
    p256dh:
      'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
    auth: 'tBHItJI5svbpez7KI4CCXg',
  };
  const ep = { waiter: '', cook: '', cashier: '', owner: '', other: '' };

  const subscribe = (token: string, url: string) =>
    http()
      .post('/api/push/subscription')
      .set(bearer(token))
      .send({ endpoint: url, keys })
      .expect(204);

  async function sentDuring(fn: () => Promise<unknown>): Promise<Sent[]> {
    const from = sent.length;
    await fn();
    await wait(300);
    return sent.slice(from);
  }

  beforeAll(async () => {
    jest.spyOn(webpush, 'sendNotification').mockImplementation(async (sub, payload) => {
      if (gone.has(sub.endpoint)) throw Object.assign(new Error('gone'), { statusCode: 410 });
      sent.push({ endpoint: sub.endpoint, msg: JSON.parse(String(payload)) as Sent['msg'] });
      return { statusCode: 201, body: '', headers: {} };
    });
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'pushA');
    b = await createTestRestaurant(prisma, 'pushB');
    sa = await sessionsFor(app, a);
    sb = await sessionsFor(app, b);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
    jest.restoreAllMocks();
  });

  it('entrega la clave pública y guarda la suscripción de cada persona', async () => {
    const key = await http().get('/api/push/key').set(bearer(sa.waiter)).expect(200);
    expect(key.body.publicKey).toEqual(expect.any(String));
    await http().get('/api/push/key').expect(401);

    ep.waiter = endpoint('mesero');
    ep.cook = endpoint('cocina');
    ep.cashier = endpoint('caja');
    ep.owner = endpoint('dueno');
    ep.other = endpoint('otro-negocio');
    await subscribe(sa.waiter, ep.waiter);
    await subscribe(sa.cook, ep.cook);
    await subscribe(sa.cashier, ep.cashier);
    await subscribe(sa.owner, ep.owner);
    await subscribe(sb.owner, ep.other);
    // Volver a suscribirse con el mismo navegador no duplica.
    await subscribe(sa.waiter, ep.waiter);
    expect(await prisma.pushSubscription.count({ where: { restaurantId: a.id } })).toBe(4);

    await http()
      .post('/api/push/subscription')
      .set(bearer(sa.waiter))
      .send({ endpoint: 'http://inseguro.test/x', keys })
      .expect(400);
  });

  it('pedido a cocina → avisa a cocina; plato listo → avisa al mesero del pedido', async () => {
    const post = (path: string, body: object) =>
      http()
        .post(path)
        .set(bearer(sa.owner))
        .send(body)
        .expect(201)
        .then((r) => r.body.id as string);
    const station = await post('/api/stations', { name: 'Cocina' });
    const cat = await post('/api/categories', { name: 'Todo' });
    const dish = await post('/api/dishes', {
      name: 'Seco de pollo',
      stationId: station,
      categoryId: cat,
      priceCents: 650,
    });
    const table = await post('/api/tables', { name: 'Mesa 7', capacity: 4 });

    let order!: OrderDto;
    const kitchen = await sentDuring(async () => {
      order = (
        await http()
          .post('/api/orders')
          .set(bearer(sa.waiter))
          .send({
            clientId: randomUUID(),
            roundClientId: randomUUID(),
            tableId: table,
            items: [{ clientId: randomUUID(), dishId: dish, quantity: 2 }],
          })
          .expect(201)
      ).body as OrderDto;
    });
    expect(kitchen).toEqual([
      {
        endpoint: ep.cook,
        msg: expect.objectContaining({
          title: 'Nuevo pedido: Mesa 7',
          body: '2× Seco de pollo',
          url: '/cocina',
        }),
      },
    ]);

    const ready = await sentDuring(() =>
      http()
        .post('/api/kds/items/status')
        .set(bearer(sa.cook))
        .send({ itemIds: [order.items[0]!.id], status: 'LISTO' })
        .expect(200),
    );
    expect(ready).toEqual([
      {
        endpoint: ep.waiter,
        msg: {
          title: 'Mesa 7: listo para llevar',
          body: '2× Seco de pollo',
          url: `/mesero/mesa/${table}`,
          tag: order.id,
        },
      },
    ]);
  });

  it('un navegador que ya no existe se borra; al cerrar sesión deja de recibir', async () => {
    gone.add(ep.cook);
    const table = (
      await http()
        .post('/api/tables')
        .set(bearer(sa.owner))
        .send({ name: 'Mesa 8', capacity: 2 })
        .expect(201)
    ).body.id as string;
    const dish = (await prisma.dish.findFirstOrThrow({ where: { restaurantId: a.id } })).id;
    await sentDuring(() =>
      http()
        .post('/api/orders')
        .set(bearer(sa.waiter))
        .send({
          clientId: randomUUID(),
          roundClientId: randomUUID(),
          tableId: table,
          items: [{ clientId: randomUUID(), dishId: dish, quantity: 1 }],
        })
        .expect(201),
    );
    expect(await prisma.pushSubscription.count({ where: { endpoint: ep.cook } })).toBe(0);

    // Solo puede quitar su propia suscripción.
    await http()
      .delete('/api/push/subscription')
      .set(bearer(sa.cashier))
      .send({ endpoint: ep.waiter })
      .expect(204);
    expect(await prisma.pushSubscription.count({ where: { endpoint: ep.waiter } })).toBe(1);
    await http()
      .delete('/api/push/subscription')
      .set(bearer(sa.waiter))
      .send({ endpoint: ep.waiter })
      .expect(204);
    expect(await prisma.pushSubscription.count({ where: { endpoint: ep.waiter } })).toBe(0);
  });

  it('desvincular el dispositivo borra sus suscripciones', async () => {
    const sub = await prisma.pushSubscription.findFirstOrThrow({ where: { endpoint: ep.cashier } });
    expect(sub.deviceId).toEqual(expect.any(String));
    await http().delete(`/api/devices/${sub.deviceId}`).set(bearer(sa.owner)).expect(204);
    expect(await prisma.pushSubscription.count({ where: { deviceId: sub.deviceId } })).toBe(0);
    // El dueño entró con contraseña (sin dispositivo): sigue suscrito.
    expect(await prisma.pushSubscription.count({ where: { endpoint: ep.owner } })).toBe(1);
  });
});
