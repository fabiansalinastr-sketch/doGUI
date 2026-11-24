import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type OnlineOrdersSummaryDto,
  type OnlinePauseDto,
  type PublicMenuDto,
  type StoreOnlineSettingsDto,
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

/** Siempre abierto (de 00:01 a 00:00 del día siguiente) y siempre cerrado. */
const ALWAYS = Array.from({ length: 7 }, () => ({ open: '00:01', close: '00:00' }));
const NEVER = Array.from({ length: 7 }, () => null);

describe('Pedidos online: horario, pausa y tiempo estimado (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let sa: Sessions;
  let slug = '';
  let sopa = '';
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const pedir = () =>
    http()
      .post(`/api/pedir-publico/${slug}/pedidos`)
      .send({
        clientId: randomUUID(),
        delivery: 'RETIRO',
        payment: 'AL_RECIBIR',
        privacyAccepted: true,
        customerName: 'Ana Ruiz',
        phone: `09${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
        items: [{ dishId: sopa, quantity: 1 }],
      });
  const menu = async () =>
    (await http().get(`/api/pedir-publico/${slug}`).expect(200)).body as PublicMenuDto;
  const settings = (body: object) =>
    http().patch('/api/store-online').set(bearer(sa.owner)).send(body);

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'horA');
    slug = (await prisma.restaurant.findUniqueOrThrow({ where: { id: a.id } })).slug;
    sa = await sessionsFor(app, a);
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
    await settings({ online: true, retiro: true }).expect(200);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('sin horario recibe siempre; con horario cerrado rechaza el pedido', async () => {
    expect((await menu()).status).toEqual({ open: true, reason: null, opensAt: null });
    await pedir().expect(200);

    await settings({ hours: NEVER }).expect(200);
    const m = await menu();
    expect(m.status).toMatchObject({ open: false, reason: 'HORARIO' });
    const r = await pedir().expect(409);
    expect((r.body as { message: string }).message).toMatch(/fuera del horario/);

    await settings({ hours: ALWAYS, etaMin: 35, etaMax: 45 }).expect(200);
    expect(await menu()).toMatchObject({ status: { open: true }, eta: '35–45 min' });
    await pedir().expect(200);
  });

  it('valida el horario y el tiempo estimado', async () => {
    await settings({ hours: [{ open: '9:00', close: '10:00' }, ...NEVER.slice(1)] }).expect(400);
    await settings({ hours: NEVER.slice(0, 6) }).expect(400);
    await settings({ etaMin: 50, etaMax: 30 }).expect(400);
    await settings({ etaMin: 2 }).expect(400);
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.waiter))
      .send({ hours: null })
      .expect(403);
    const s = (await settings({ hours: null }).expect(200)).body as StoreOnlineSettingsDto;
    expect(s).toMatchObject({ hours: null, etaMin: 35, etaMax: 45 });
  });

  it('el personal pausa y reanuda; en pausa no entran pedidos', async () => {
    await http()
      .post('/api/store-online/pause')
      .set(bearer(sa.cook))
      .send({ minutes: 30 })
      .expect(403);
    await http()
      .post('/api/store-online/pause')
      .set(bearer(sa.waiter))
      .send({ minutes: 2 })
      .expect(400);
    const p = (
      await http()
        .post('/api/store-online/pause')
        .set(bearer(sa.waiter))
        .send({ minutes: 30 })
        .expect(200)
    ).body as OnlinePauseDto;
    expect(p).toMatchObject({ open: false, reason: 'PAUSA' });
    expect(p.opensAt).toMatch(/a las \d\d:\d\d$/);
    expect(p.pausedUntil).not.toBeNull();
    const r = await pedir().expect(409);
    expect((r.body as { message: string }).message).toMatch(/no estamos recibiendo pedidos/);
    const sum = (await http().get('/api/web-orders/resumen').set(bearer(sa.cashier)).expect(200))
      .body as OnlineOrdersSummaryDto;
    expect(sum).toMatchObject({ enabled: true, pause: { reason: 'PAUSA' } });

    // «Hasta que la reanude»: sin hora prometida.
    const ind = (
      await http()
        .post('/api/store-online/pause')
        .set(bearer(sa.cashier))
        .send({ minutes: null })
        .expect(200)
    ).body as OnlinePauseDto;
    expect(ind).toMatchObject({ reason: 'PAUSA', opensAt: null });

    const back = (await http().post('/api/store-online/resume').set(bearer(sa.waiter)).expect(200))
      .body as OnlinePauseDto;
    expect(back).toMatchObject({ open: true, pausedUntil: null });
    await pedir().expect(200);
  });
});
