import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { type CashSessionDto, type ProductDto, type SaleDto } from '@dogui/shared';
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

describe('Tienda: cambios de talla o color (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let sa: Sessions;
  let camiseta: ProductDto;
  let medias: ProductDto;
  let jean: ProductDto;
  let original: SaleDto;
  let cambio1: SaleDto;
  let cambio2: SaleDto;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const S = () => camiseta.variants.find((v) => v.size === 'S')!.id;
  const M = () => camiseta.variants.find((v) => v.size === 'M')!.id;
  const stock = async (variantId: string) =>
    (await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).stock;
  const get = async (id: string) =>
    (await http().get(`/api/sales/${id}`).set(bearer(sa.cashier)).expect(200)).body as SaleDto;
  const exchange = (saleId: string, body: object, token = sa.cashier) =>
    http()
      .post(`/api/sales/${saleId}/exchange`)
      .set(bearer(token))
      .send({ clientId: randomUUID(), customer: CF, payments: [], ...body });

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'cambA');
    await prisma.restaurant.update({ where: { id: a.id }, data: { businessType: 'TIENDA' } });
    sa = await sessionsFor(app, a);
    const product = async (body: object) =>
      (await http().post('/api/products').set(bearer(sa.owner)).send(body).expect(201))
        .body as ProductDto;
    camiseta = await product({ name: 'Camiseta', priceCents: 1000, sizes: ['S', 'M'], colors: [] });
    medias = await product({ name: 'Medias', priceCents: 300, sizes: [], colors: [] });
    jean = await product({ name: 'Jean', priceCents: 2500, sizes: [], colors: [] });
    await http()
      .post('/api/stock/entries')
      .set(bearer(sa.owner))
      .send({
        lines: [
          ...camiseta.variants.map((v) => ({ variantId: v.id, quantity: 5, unitCostCents: 400 })),
          { variantId: medias.variants[0]!.id, quantity: 5, unitCostCents: 100 },
          { variantId: jean.variants[0]!.id, quantity: 5, unitCostCents: 1200 },
        ],
      })
      .expect(200);
    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(sa.cashier))
      .send({ openingCents: 0 })
      .expect(201);
    original = (
      (
        await http()
          .post('/api/sales')
          .set(bearer(sa.cashier))
          .send({
            clientId: randomUUID(),
            items: [{ variantId: S(), quantity: 2 }],
            customer: CF,
            payments: [{ method: 'EFECTIVO', amountCents: 2000 }],
          })
          .expect(200)
      ).body as { sale: SaleDto }
    ).sale;
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('cambio de talla por el mismo valor: sin cobro, el stock se mueve y queda enlazado', async () => {
    const item = original.items[0]!;
    cambio1 = (
      (
        await exchange(original.id, {
          returns: [{ saleItemId: item.id, quantity: 1 }],
          items: [{ variantId: M(), quantity: 1 }],
        }).expect(200)
      ).body as { sale: SaleDto }
    ).sale;
    expect(cambio1).toMatchObject({ totalCents: 0, discountCents: 1000 });
    expect(cambio1.discountReason).toBe(`Cambio de la venta ${original.number}`);
    expect(cambio1.exchangeOf).toMatchObject({
      id: original.id,
      returns: [{ productName: 'Camiseta', variantLabel: 'S', quantity: 1 }],
    });
    expect(await stock(S())).toBe(4);
    expect(await stock(M())).toBe(4);
    const o = await get(original.id);
    expect(o.items[0]!.returnedQty).toBe(1);
    expect(o.exchanges).toEqual([{ id: cambio1.id, number: cambio1.number, voided: false }]);
  });

  it('no se devuelve más de lo vendido ni se cambia por algo más barato', async () => {
    const item = original.items[0]!;
    await exchange(original.id, {
      returns: [{ saleItemId: item.id, quantity: 2 }],
      items: [{ variantId: M(), quantity: 2 }],
    }).expect(400);
    const cheaper = await exchange(original.id, {
      returns: [{ saleItemId: item.id, quantity: 1 }],
      items: [{ variantId: medias.variants[0]!.id, quantity: 1 }],
    }).expect(400);
    expect((cheaper.body as { message: string }).message).toMatch(/vale menos/);
    await exchange(
      original.id,
      {
        returns: [{ saleItemId: item.id, quantity: 1 }],
        items: [{ variantId: M(), quantity: 1 }],
      },
      sa.cook,
    ).expect(403);
  });

  it('cambio por algo más caro: se cobra solo la diferencia', async () => {
    const item = original.items[0]!;
    await exchange(original.id, {
      returns: [{ saleItemId: item.id, quantity: 1 }],
      items: [{ variantId: jean.variants[0]!.id, quantity: 1 }],
      payments: [{ method: 'EFECTIVO', amountCents: 1000 }],
    }).expect(400);
    cambio2 = (
      (
        await exchange(original.id, {
          returns: [{ saleItemId: item.id, quantity: 1 }],
          items: [{ variantId: jean.variants[0]!.id, quantity: 1 }],
          payments: [{ method: 'EFECTIVO', amountCents: 1500 }],
        }).expect(200)
      ).body as { sale: SaleDto }
    ).sale;
    expect(cambio2.totalCents).toBe(1500);
    expect((await get(original.id)).items[0]!.returnedQty).toBe(2);
    expect(await stock(S())).toBe(5);
    const cash = (await http().get('/api/cash-sessions/current').set(bearer(sa.cashier)))
      .body as CashSessionDto;
    expect(cash.totalsByMethod.EFECTIVO).toBe(3500);
  });

  it('anular: la original no mientras tenga cambios; anular el cambio lo deshace', async () => {
    const res = await http()
      .post(`/api/sales/${original.id}/void`)
      .set(bearer(sa.owner))
      .send({ reason: 'Prueba', refundMethod: 'EFECTIVO' })
      .expect(409);
    expect((res.body as { message: string }).message).toMatch(/cambio/);

    await http()
      .post(`/api/sales/${cambio2.id}/void`)
      .set(bearer(sa.owner))
      .send({ reason: 'Se arrepintió', refundMethod: 'EFECTIVO' })
      .expect(200);
    // El jean vuelve y la talla S vuelve a estar vendida en la original.
    expect(await stock(jean.variants[0]!.id)).toBe(5);
    expect(await stock(S())).toBe(4);
    expect((await get(original.id)).items[0]!.returnedQty).toBe(1);

    await http()
      .post(`/api/sales/${cambio1.id}/void`)
      .set(bearer(sa.owner))
      .send({ reason: 'Deshacer', refundMethod: 'EFECTIVO' })
      .expect(200);
    expect(await stock(M())).toBe(5);
    expect(await stock(S())).toBe(3);
    // Ya sin cambios activos, la original se puede anular: vuelven sus 2 prendas.
    await http()
      .post(`/api/sales/${original.id}/void`)
      .set(bearer(sa.owner))
      .send({ reason: 'Devolución', refundMethod: 'EFECTIVO' })
      .expect(200);
    expect(await stock(S())).toBe(5);
  });
});
