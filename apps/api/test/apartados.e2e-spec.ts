import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { type CashSessionDto, type LayawayDto, type ProductDto, type SaleDto } from '@dogui/shared';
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
const CF = { idType: 'CONSUMIDOR_FINAL' };
const cash = (amountCents: number) => [{ method: 'EFECTIVO', amountCents }];

describe('Tienda: apartados con abono (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let sa: Sessions;
  let vestido: ProductDto;
  let ap: LayawayDto;
  let ap2: LayawayDto;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const variant = () => vestido.variants[0]!.id;
  const stock = async () =>
    (await prisma.productVariant.findUniqueOrThrow({ where: { id: variant() } })).stock;
  const current = async () =>
    (await http().get('/api/cash-sessions/current').set(bearer(sa.cashier)).expect(200))
      .body as CashSessionDto;
  const create = (body: object) =>
    http()
      .post('/api/layaways')
      .set(bearer(sa.cashier))
      .send({
        clientId: randomUUID(),
        customerName: 'Lucía Mora',
        phone: '0987654321',
        items: [{ variantId: variant(), quantity: 1 }],
        payments: [],
        ...body,
      });

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'apA');
    await prisma.restaurant.update({ where: { id: a.id }, data: { businessType: 'TIENDA' } });
    sa = await sessionsFor(app, a);
    vestido = (
      await http()
        .post('/api/products')
        .set(bearer(sa.owner))
        .send({ name: 'Vestido', priceCents: 5000, sizes: [], colors: [] })
        .expect(201)
    ).body as ProductDto;
    await http()
      .post('/api/stock/entries')
      .set(bearer(sa.owner))
      .send({ lines: [{ variantId: variant(), quantity: 3, unitCostCents: 2000 }] })
      .expect(200);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('apartar con abono: necesita caja abierta y separa la prenda del stock', async () => {
    await create({ payments: cash(1000) }).expect(409);
    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(sa.cashier))
      .send({ openingCents: 0 })
      .expect(201);
    await create({ payments: cash(5000) }).expect(400);
    ap = (await create({ payments: cash(1000), dueDate: '2099-12-31' }).expect(200))
      .body as LayawayDto;
    expect(ap).toMatchObject({
      number: 1,
      status: 'ACTIVO',
      totalCents: 5000,
      paidCents: 1000,
      balanceCents: 4000,
      overdue: false,
    });
    expect(await stock()).toBe(2);
    expect((await current()).totalsByMethod.EFECTIVO).toBe(1000);
  });

  it('abonos parciales; el último pago es «liquidar» y emite la venta completa', async () => {
    await http()
      .post(`/api/layaways/${ap.id}/payments`)
      .set(bearer(sa.cashier))
      .send({ payments: cash(4000) })
      .expect(400);
    const r = (
      await http()
        .post(`/api/layaways/${ap.id}/payments`)
        .set(bearer(sa.cashier))
        .send({ payments: cash(1500) })
        .expect(200)
    ).body as { layaway: LayawayDto };
    expect(r.layaway).toMatchObject({ paidCents: 2500, balanceCents: 2500 });
    expect(r.layaway.payments).toHaveLength(2);

    await http()
      .post(`/api/layaways/${ap.id}/complete`)
      .set(bearer(sa.cashier))
      .send({ clientId: randomUUID(), customer: CF, payments: cash(2000) })
      .expect(400);
    const done = (
      await http()
        .post(`/api/layaways/${ap.id}/complete`)
        .set(bearer(sa.cashier))
        .send({ clientId: randomUUID(), customer: CF, payments: cash(2500) })
        .expect(200)
    ).body as { sale: SaleDto };
    expect(done.sale).toMatchObject({ totalCents: 5000, payments: [] });
    expect(done.sale.layaway).toEqual({ number: 1, paidCents: 5000 });
    // La prenda ya había salido del stock: no se vuelve a descontar.
    expect(await stock()).toBe(2);
    const l = (await http().get(`/api/layaways/${ap.id}`).set(bearer(sa.cashier)).expect(200))
      .body as LayawayDto;
    expect(l).toMatchObject({ status: 'COMPLETADO', saleId: done.sale.id, balanceCents: 0 });
    // Caja: 1000 + 1500 + 2500, sin contar dos veces la venta.
    expect((await current()).totalsByMethod.EFECTIVO).toBe(5000);
    await http()
      .post(`/api/layaways/${ap.id}/payments`)
      .set(bearer(sa.cashier))
      .send({ payments: cash(100) })
      .expect(409);
  });

  it('cancelar (dueño): la prenda vuelve; lo abonado se devuelve si se elige', async () => {
    ap2 = (await create({ payments: cash(800), dueDate: '2020-01-01' }).expect(200))
      .body as LayawayDto;
    expect(ap2.overdue).toBe(true);
    expect(await stock()).toBe(1);
    await http()
      .post(`/api/layaways/${ap2.id}/cancel`)
      .set(bearer(sa.cashier))
      .send({ reason: 'No volvió', refund: true, refundMethod: 'EFECTIVO' })
      .expect(403);
    const c = (
      await http()
        .post(`/api/layaways/${ap2.id}/cancel`)
        .set(bearer(sa.owner))
        .send({ reason: 'Pidió su dinero', refund: true, refundMethod: 'EFECTIVO' })
        .expect(200)
    ).body as LayawayDto;
    expect(c).toMatchObject({ status: 'CANCELADO', refundCents: 800 });
    expect(await stock()).toBe(2);
    const s = await current();
    expect(s.refundsCents).toBe(800);
    expect(s.expectedCashCents).toBe(5000);

    const open = (await http().get('/api/layaways').set(bearer(sa.cashier)).expect(200))
      .body as LayawayDto[];
    expect(open).toEqual([]);
  });
});
