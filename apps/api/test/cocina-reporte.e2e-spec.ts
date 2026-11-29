import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type BillingOverviewDto,
  type IngredientDto,
  type KitchenReportDto,
  type OrderDto,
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

describe('Panel: reporte de cocina del periodo (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let s: Sessions;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(
    new Date(),
  );

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'repcocA');
    s = await sessionsFor(app, a);
    const post = (path: string, body: object, who = s.owner) =>
      http()
        .post(path)
        .set(bearer(who))
        .send(body)
        .expect(201)
        .then((r) => r.body as { id: string });
    const st = (await post('/api/stations', { name: 'Cocina' })).id;
    const cat = (await post('/api/categories', { name: 'Platos' })).id;
    const seco = (
      await post('/api/dishes', { name: 'Seco', stationId: st, categoryId: cat, priceCents: 850 })
    ).id;
    const agua = (
      await post('/api/dishes', {
        name: 'Agua',
        stationId: st,
        categoryId: cat,
        priceCents: 100,
        ivaRateBp: 0,
      })
    ).id;
    const pollo = (await post('/api/kitchen/ingredients', {
      name: 'Pollo',
      unit: 'G',
      costPerBigUnitCents: 450,
    })) as unknown as IngredientDto;
    await http()
      .put(`/api/kitchen/dishes/${seco}/recipe`)
      .set(bearer(s.owner))
      .send({ items: [{ ingredientId: pollo.id, quantity: 250 }] })
      .expect(200);
    await post('/api/kitchen/purchases', {
      ingredientId: pollo.id,
      quantity: 2000,
      totalCents: 900,
    });
    await http()
      .post(`/api/kitchen/ingredients/${pollo.id}/waste`)
      .set(bearer(s.owner))
      .send({ quantity: 100, reason: 'Se dañó' })
      .expect(200);

    const table = (await post('/api/tables', { name: 'Mesa 1', capacity: 4 })).id;
    const order = (await post(
      '/api/orders',
      {
        clientId: randomUUID(),
        roundClientId: randomUUID(),
        tableId: table,
        items: [
          { clientId: randomUUID(), dishId: seco, quantity: 2 },
          { clientId: randomUUID(), dishId: agua, quantity: 1 },
        ],
      },
      s.waiter,
    )) as unknown as OrderDto;
    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(s.cashier))
      .send({ openingCents: 0 })
      .expect(201);
    const bill = (
      (
        await http()
          .post(`/api/orders/${order.id}/bills`)
          .set(bearer(s.cashier))
          .send({ mode: 'NINGUNA' })
          .expect(200)
      ).body as BillingOverviewDto
    ).bills[0]!;
    await http()
      .post(`/api/bills/${bill.id}/pay`)
      .set(bearer(s.cashier))
      .send({
        customer: { idType: 'CONSUMIDOR_FINAL' },
        payments: [{ method: 'EFECTIVO', amountCents: bill.totalCents }],
      })
      .expect(200);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('costo de comida, ganancia, cobertura, compras y mermas del periodo', async () => {
    const url = `/api/reports/kitchen?from=${today}&to=${today}`;
    await http().get(url).set(bearer(s.cashier)).expect(403);
    const r = (await http().get(url).set(bearer(s.owner)).expect(200)).body as KitchenReportDto;
    // Seco: 2 × 8,50 con IVA 15 % = 14,78 sin IVA; costo 2 × 250 g × 0,45 ¢ = 2,25.
    expect(r.netSalesWithRecipeCents).toBeCloseTo(1478.26);
    expect(r.costCents).toBe(225);
    expect(r.foodCostPct).toBe(15.2);
    expect(r.grossProfitCents).toBeCloseTo(1253.26);
    // Agua (sin receta, IVA 0 %): 1,00 que no entra al cálculo del costo.
    expect(r.netSalesCents).toBeCloseTo(1578.26);
    expect(r.coveragePct).toBe(93.7);
    expect(r.withoutRecipe).toEqual([expect.objectContaining({ name: 'Agua', quantity: 1 })]);
    expect(r.topProfit[0]).toMatchObject({ name: 'Seco', quantity: 2, foodCostPct: 15.2 });
    expect(r).toMatchObject({ purchasesCents: 900, wasteCents: 45, countDiffCents: 0 });
  });
});
