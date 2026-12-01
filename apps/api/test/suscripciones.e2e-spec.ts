import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  type LoginResponse,
  type MeResponse,
  type PlatformCreateRestaurantResponse,
  type PlatformLoginResponse,
  type PlatformOverviewDto,
  type RegisterPaymentResponse,
  type SubscriptionPaymentDto,
  extendPaidUntil,
  SUSPENSION_POR_PAGO,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { upsertPlatformAdmin } from '../src/admin/crear-admin';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { SubscriptionsService } from '../src/platform/subscriptions.service';
import { type MailMessage, Mailer } from '../src/sri/mailer';
import { createTestRestaurant, deleteRestaurants, type TestRestaurant } from './helpers';

const DAY = 86_400_000;

/** Suscripción a doGui: prueba de 15 días, pagos, aviso de vencimiento y suspensión automática. */
describe('Suscripciones (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let subs: SubscriptionsService;
  let old: TestRestaurant;
  let created: PlatformCreateRestaurantResponse;
  let token: string;
  const sent: MailMessage[] = [];
  const mailer = {
    configured: () => true,
    send: async (m: MailMessage) => {
      sent.push(m);
    },
  };
  const email = `admin-${randomUUID().slice(0, 8)}@dogui.test`;
  const password = 'ClaveAdmin-2026';
  const http = () => request(app.getHttpServer());
  const asAdmin = () => ({ Authorization: `Bearer ${token}` });
  const row = () => prisma.restaurant.findUniqueOrThrow({ where: { id: created.restaurantId } });
  const ownerLogin = () =>
    http()
      .post('/api/auth/login')
      .send({ email: created.ownerEmail, password: created.generatedPassword });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Mailer)
      .useValue(mailer)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    subs = app.get(SubscriptionsService);
    old = await createTestRestaurant(prisma, 'sin-plan');
    await upsertPlatformAdmin(prisma, { name: 'Admin doGui', email, password });
    token = (
      (await http().post('/api/plataforma/login').send({ email, password }).expect(200))
        .body as PlatformLoginResponse
    ).accessToken;
    created = (
      await http()
        .post('/api/plataforma/restaurantes')
        .set(asAdmin())
        .send({
          name: `Panadería ${randomUUID().slice(0, 6)}`,
          ownerName: 'Rosa Mora',
          ownerEmail: `rosa-${randomUUID().slice(0, 8)}@pan.test`,
        })
        .expect(201)
    ).body as PlatformCreateRestaurantResponse;
  });

  afterAll(async () => {
    await prisma.platformAdmin.deleteMany({ where: { email } });
    await deleteRestaurants(prisma, [old.id, created.restaurantId]);
    await prisma.$disconnect();
    await app.close();
  });

  it('un negocio nuevo empieza con 15 días de prueba y el dueño lo ve', async () => {
    const r = await row();
    expect(r.plan).toBe('PRUEBA');
    expect(Math.abs(r.paidUntil!.getTime() - (Date.now() + 15 * DAY))).toBeLessThan(60_000);

    const overview = (await http().get('/api/plataforma/resumen').set(asAdmin()).expect(200))
      .body as PlatformOverviewDto;
    const mine = overview.restaurants.find((x) => x.id === created.restaurantId)!;
    expect(mine.subscription).toMatchObject({ plan: 'PRUEBA', status: 'PRUEBA', daysLeft: 15 });
    expect(overview.restaurants.find((x) => x.id === old.id)!.subscription.status).toBe('SIN_PLAN');

    const login = (await ownerLogin().expect(200)).body as LoginResponse;
    const me = (
      await http()
        .get('/api/auth/me')
        .set({ Authorization: `Bearer ${login.accessToken}` })
        .expect(200)
    ).body as MeResponse;
    expect(me.subscription).toMatchObject({ plan: 'PRUEBA', status: 'PRUEBA' });
  });

  it('un pago durante la prueba se suma al final de la prueba (no se pierden días)', async () => {
    const trialEnd = (await row()).paidUntil!;
    const res = (
      await http()
        .post(`/api/plataforma/restaurantes/${created.restaurantId}/pagos`)
        .set(asAdmin())
        .send({ plan: 'MENSUAL', method: 'TRANSFERENCIA', reference: 'TRX-001' })
        .expect(201)
    ).body as RegisterPaymentResponse;
    expect(res.payment).toMatchObject({
      plan: 'MENSUAL',
      baseCents: 2000,
      ivaCents: 300,
      totalCents: 2300,
      reference: 'TRX-001',
      adminEmail: email,
      periodStart: trialEnd.toISOString(),
    });
    const expected = extendPaidUntil(trialEnd, 'MENSUAL', new Date()).end;
    expect(res.subscription).toMatchObject({ plan: 'MENSUAL', paidUntil: expected.toISOString() });
    expect(res.reactivated).toBe(false);

    const list = (
      await http()
        .get(`/api/plataforma/restaurantes/${created.restaurantId}/pagos`)
        .set(asAdmin())
        .expect(200)
    ).body as SubscriptionPaymentDto[];
    expect(list).toHaveLength(1);
  });

  it('avisa al dueño por correo 5 días antes, una sola vez por vencimiento', async () => {
    await prisma.restaurant.update({
      where: { id: created.restaurantId },
      data: { paidUntil: new Date(Date.now() + 3 * DAY) },
    });
    sent.length = 0;
    await subs.tick();
    const mine = sent.filter((m) => m.to === created.ownerEmail);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.subject).toMatch(/vence el/);
    expect(mine[0]!.html).toContain('$23');

    sent.length = 0;
    await subs.tick();
    expect(sent.filter((m) => m.to === created.ownerEmail)).toHaveLength(0);
  });

  it('al vencer se suspende solo; reactivar a mano no sirve; el pago lo reactiva', async () => {
    await prisma.restaurant.update({
      where: { id: created.restaurantId },
      data: { paidUntil: new Date(Date.now() - 60_000) },
    });
    await subs.tick();
    const r = await row();
    expect(r.suspendedAt).not.toBeNull();
    expect(r.suspendedReason).toBe(SUSPENSION_POR_PAGO);
    await ownerLogin().expect(403);
    // Un negocio sin plan nunca se suspende solo.
    expect(
      (await prisma.restaurant.findUniqueOrThrow({ where: { id: old.id } })).suspendedAt,
    ).toBeNull();

    await http()
      .post(`/api/plataforma/restaurantes/${created.restaurantId}/reactivar`)
      .set(asAdmin())
      .expect(400);

    const res = (
      await http()
        .post(`/api/plataforma/restaurantes/${created.restaurantId}/pagos`)
        .set(asAdmin())
        .send({ plan: 'ANUAL', method: 'EFECTIVO' })
        .expect(201)
    ).body as RegisterPaymentResponse;
    expect(res.reactivated).toBe(true);
    expect(res.payment.totalCents).toBe(23000);
    expect(res.subscription.status).toBe('AL_DIA');
    expect(res.subscription.daysLeft).toBeGreaterThanOrEqual(364);
    expect((await row()).suspendedAt).toBeNull();
    await ownerLogin().expect(200);
  });

  it('vencimiento a mano y quitar el plan', async () => {
    const put = (paidUntil: string | null) =>
      http()
        .put(`/api/plataforma/restaurantes/${created.restaurantId}/vencimiento`)
        .set(asAdmin())
        .send({ paidUntil });
    const res = (await put('2031-03-15').expect(200)).body as {
      subscription: { paidUntil: string };
    };
    expect(res.subscription.paidUntil).toBe('2031-03-16T04:59:59.999Z');
    await put('15/03/2031').expect(400);

    await put(null).expect(200);
    expect(await row()).toMatchObject({ plan: null, paidUntil: null });
    await subs.tick();
    expect((await row()).suspendedAt).toBeNull();
  });

  it('valida el pago', async () => {
    const post = (body: object) =>
      http()
        .post(`/api/plataforma/restaurantes/${created.restaurantId}/pagos`)
        .set(asAdmin())
        .send(body);
    await post({ plan: 'SEMANAL', method: 'EFECTIVO' }).expect(400);
    await post({ plan: 'MENSUAL', method: 'BITCOIN' }).expect(400);
    await http()
      .post(`/api/plataforma/restaurantes/${created.restaurantId}/pagos`)
      .send({ plan: 'MENSUAL', method: 'EFECTIVO' })
      .expect(401);
  });
});
