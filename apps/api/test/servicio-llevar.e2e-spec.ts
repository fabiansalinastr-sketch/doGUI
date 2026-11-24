import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type BillingOverviewDto,
  type OrderDto,
  type PublicMenuDto,
  type TakeawayResponse,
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

describe('Servicio en pedidos para llevar y a domicilio (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let sa: Sessions;
  let slug = '';
  let sopa = '';
  let mesa = '';
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());

  const order = async (tableId: string) =>
    (
      await http()
        .post('/api/orders')
        .set(bearer(sa.waiter))
        .send({
          clientId: randomUUID(),
          roundClientId: randomUUID(),
          tableId,
          items: [{ clientId: randomUUID(), dishId: sopa, quantity: 2 }],
        })
        .expect(201)
    ).body as OrderDto;
  const billing = async (orderId: string) =>
    (await http().get(`/api/orders/${orderId}/billing`).set(bearer(sa.cashier)).expect(200))
      .body as BillingOverviewDto;

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'servA');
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
    mesa = await post('/api/tables', { name: 'Mesa 1', capacity: 4 });
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('por defecto el servicio se cobra igual en mesa y para llevar', async () => {
    const t = (await http().post('/api/tables/takeaway').set(bearer(sa.waiter)).expect(200))
      .body as TakeawayResponse;
    const llevar = await billing((await order(t.tableId)).id);
    expect(llevar.serviceRateBp).toBe(1000);
    expect(llevar.totals.serviceCents).toBeGreaterThan(0);
  });

  it('el dueño lo apaga para llevar: la mesa lo mantiene y la carta online lo refleja', async () => {
    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.cashier))
      .send({ serviceOnTakeaway: false })
      .expect(403);
    const s = await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.owner))
      .send({ serviceOnTakeaway: false })
      .expect(200);
    expect(s.body.serviceOnTakeaway).toBe(false);

    const enMesa = await order(mesa);
    expect((await billing(enMesa.id)).totals.serviceCents).toBeGreaterThan(0);

    const t2 = (await http().post('/api/tables/takeaway').set(bearer(sa.waiter)).expect(200))
      .body as TakeawayResponse;
    const llevar = await order(t2.tableId);
    const b = await billing(llevar.id);
    expect(b.serviceRateBp).toBe(0);
    expect(b.totals).toMatchObject({ serviceCents: 0, totalCents: 1000 });
    // La cuenta generada guarda el servicio que corresponde.
    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(sa.cashier))
      .send({ openingCents: 0 })
      .expect(201);
    const made = (
      await http()
        .post(`/api/orders/${llevar.id}/bills`)
        .set(bearer(sa.cashier))
        .send({ mode: 'NINGUNA' })
        .expect(200)
    ).body as BillingOverviewDto;
    expect(made.bills[0]).toMatchObject({ totalCents: 1000 });

    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({ online: true })
      .expect(200);
    const m = (await http().get(`/api/pedir-publico/${slug}`).expect(200)).body as PublicMenuDto;
    expect(m.serviceRateBp).toBe(0);
  });
});
