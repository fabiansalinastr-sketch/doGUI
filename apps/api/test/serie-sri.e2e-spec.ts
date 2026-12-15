import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { type ProductDto, type SaleDto, type SriSettingsDto } from '@dogui/shared';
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

describe('Numeración de comprobantes por local (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let t: TestRestaurant;
  let otro: TestRestaurant;
  let st: Sessions;
  let so: Sessions;
  const ruc = `17${String(Date.now()).slice(-8)}001`;
  const bearer = (tk: string) => ({ Authorization: `Bearer ${tk}` });
  const http = () => request(app.getHttpServer());
  const setSeries = (s: Sessions, body: object) =>
    http().put('/api/sri/series').set(bearer(s.owner)).send(body);
  const series = async (s: Sessions) =>
    (
      (await http().get('/api/sri/settings').set(bearer(s.owner)).expect(200))
        .body as SriSettingsDto
    ).series;

  beforeAll(async () => {
    app = await bootApp();
    t = await createTestRestaurant(prisma, 'serieT');
    otro = await createTestRestaurant(prisma, 'serieO');
    // Dos locales del mismo dueño: el mismo RUC.
    await prisma.restaurant.update({ where: { id: t.id }, data: { businessType: 'TIENDA', ruc } });
    await prisma.restaurant.update({ where: { id: otro.id }, data: { ruc } });
    st = await sessionsFor(app, t);
    so = await sessionsFor(app, otro);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [t.id, otro.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('por defecto 001-001 desde el 1; solo el dueño la cambia', async () => {
    expect(await series(st)).toEqual({
      establishment: '001',
      emissionPoint: '001',
      nextInvoice: 1,
      nextCreditNote: 1,
    });
    await setSeries(
      { ...st, owner: st.cashier },
      { establishment: '002', emissionPoint: '001', nextInvoice: 1, nextCreditNote: 1 },
    ).expect(403);
    await setSeries(st, {
      establishment: '000',
      emissionPoint: '001',
      nextInvoice: 1,
      nextCreditNote: 1,
    }).expect(400);
    await setSeries(st, {
      establishment: '1',
      emissionPoint: '001',
      nextInvoice: 1,
      nextCreditNote: 1,
    }).expect(400);
  });

  it('dos locales con el mismo RUC no pueden usar la misma serie', async () => {
    const res = await setSeries(so, {
      establishment: '001',
      emissionPoint: '001',
      nextInvoice: 1,
      nextCreditNote: 1,
    }).expect(409);
    expect(res.body.message).toContain('mismo RUC');

    await setSeries(so, {
      establishment: '002',
      emissionPoint: '001',
      nextInvoice: 1,
      nextCreditNote: 1,
    }).expect(200);
    expect((await series(so)).establishment).toBe('002');
  });

  it('sigue desde el número indicado y no deja volver a uno ya usado', async () => {
    await setSeries(st, {
      establishment: '001',
      emissionPoint: '003',
      nextInvoice: 1250,
      nextCreditNote: 40,
    }).expect(200);

    const gorra = (
      await http()
        .post('/api/products')
        .set(bearer(st.owner))
        .send({ name: 'Gorra', priceCents: 1000, sizes: [], colors: [] })
        .expect(201)
    ).body as ProductDto;
    const v = gorra.variants[0]!.id;
    await http()
      .post('/api/stock/entries')
      .set(bearer(st.owner))
      .send({ lines: [{ variantId: v, quantity: 3, unitCostCents: 400 }] })
      .expect(200);
    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(st.cashier))
      .send({ openingCents: 0 })
      .expect(201);
    const sale = (
      await http()
        .post('/api/sales')
        .set(bearer(st.cashier))
        .send({
          clientId: randomUUID(),
          items: [{ variantId: v, quantity: 1 }],
          customer: { idType: 'CONSUMIDOR_FINAL' },
          payments: [{ method: 'EFECTIVO', amountCents: 1000 }],
        })
        .expect(200)
    ).body as { sale: SaleDto };
    expect(sale.sale.number).toBe('001-003-000001250');
    expect((await series(st)).nextInvoice).toBe(1251);

    const back = await setSeries(st, {
      establishment: '001',
      emissionPoint: '003',
      nextInvoice: 1250,
      nextCreditNote: 40,
    }).expect(400);
    expect(back.body.message).toContain('1251 o mayor');

    // En otra serie se puede empezar desde 1; al volver a la 001-003 no se repite el 1250.
    await setSeries(st, {
      establishment: '001',
      emissionPoint: '004',
      nextInvoice: 1,
      nextCreditNote: 1,
    }).expect(200);
    await setSeries(st, {
      establishment: '001',
      emissionPoint: '003',
      nextInvoice: 1251,
      nextCreditNote: 40,
    }).expect(200);
  });
});
