import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type CashSessionDto,
  type KardexDto,
  type ProductDto,
  type SaleDto,
  type SaleListItemDto,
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

describe('Tienda: ventas en caja (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  let camisa: ProductDto;
  let m = '';
  let firstSale: SaleDto;

  const sell = (body: object, token = sa.cashier) =>
    http()
      .post('/api/sales')
      .set(bearer(token))
      .send({ clientId: randomUUID(), customer: { idType: 'CONSUMIDOR_FINAL' }, ...body });

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'ventasA');
    b = await createTestRestaurant(prisma, 'ventasB');
    await prisma.restaurant.updateMany({
      where: { id: { in: [a.id, b.id] } },
      // Precios con IVA 15 % incluido (el valor por defecto de doGui).
      data: { businessType: 'TIENDA', ivaRateBp: 1500, pricesIncludeIva: true },
    });
    sa = await sessionsFor(app, a);
    sb = await sessionsFor(app, b);
    camisa = (
      await http()
        .post('/api/products')
        .set(bearer(sa.owner))
        .send({ name: 'Camisa', priceCents: 2300, sizes: ['M'], colors: ['Blanco'] })
        .expect(201)
    ).body as ProductDto;
    m = camisa.variants[0]!.id;
    await http()
      .post('/api/stock/entries')
      .set(bearer(sa.owner))
      .send({ lines: [{ variantId: m, quantity: 5, unitCostCents: 1000 }] })
      .expect(200);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('sin caja abierta no se vende; el mesero no vende', async () => {
    const r = await sell({
      items: [{ variantId: m, quantity: 1 }],
      payments: [{ method: 'EFECTIVO', amountCents: 2300 }],
    }).expect(409);
    expect(r.body.message).toMatch(/caja/i);
    await sell({ items: [{ variantId: m, quantity: 1 }], payments: [] }, sa.waiter).expect(403);
    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(sa.cashier))
      .send({ openingCents: 1000 })
      .expect(201);
  });

  it('vende con vuelto, emite comprobante y descuenta el stock en el kardex', async () => {
    const body = {
      clientId: randomUUID(),
      customer: { idType: 'CONSUMIDOR_FINAL', name: 'Lucía' },
      items: [{ variantId: m, quantity: 2 }],
      payments: [{ method: 'EFECTIVO', amountCents: 4600, receivedCents: 5000 }],
    };
    const r = (await http().post('/api/sales').set(bearer(sa.cashier)).send(body).expect(200))
      .body as { sale: SaleDto; changeCents: number };
    firstSale = r.sale;
    expect(r.changeCents).toBe(400);
    expect(r.sale).toMatchObject({
      number: '001-001-000000001',
      status: 'VENDIDA',
      totalCents: 4600,
      ivaCents: 600,
      baseCents: 4000,
      customer: { name: 'CONSUMIDOR FINAL', aNombreDe: 'Lucía' },
    });
    expect(r.sale.items[0]).toMatchObject({
      productName: 'Camisa',
      variantLabel: 'M · Blanco',
      quantity: 2,
    });
    // Reintento con el mismo id: la misma venta, sin cobrar ni descontar otra vez.
    const again = (await http().post('/api/sales').set(bearer(sa.cashier)).send(body).expect(200))
      .body as { sale: SaleDto };
    expect(again.sale.id).toBe(firstSale.id);

    const k = (await http().get(`/api/variants/${m}/kardex`).set(bearer(sa.owner)).expect(200))
      .body as KardexDto;
    expect(k.variant.stock).toBe(3);
    expect(k.moves[0]).toMatchObject({ kind: 'VENTA', quantity: -2, stockAfter: 3 });
    expect(k.moves[0]!.note).toBe('Venta 001-001-000000001');
  });

  it('no vende más de lo que hay; los pagos deben cuadrar', async () => {
    const r = await sell({
      items: [{ variantId: m, quantity: 4 }],
      payments: [{ method: 'EFECTIVO', amountCents: 9200 }],
    }).expect(409);
    expect(r.body.message).toMatch(/Solo hay 3/);
    await sell({
      items: [{ variantId: m, quantity: 1 }],
      payments: [{ method: 'TARJETA', amountCents: 1000 }],
    }).expect(400);
  });

  it('solo el dueño da descuentos', async () => {
    const discount = { type: 'MONTO', value: 300, reason: 'Cliente frecuente' };
    await sell({
      items: [{ variantId: m, quantity: 1 }],
      discount,
      payments: [{ method: 'TARJETA', amountCents: 2000 }],
    }).expect(403);
    const r = (
      await sell(
        {
          items: [{ variantId: m, quantity: 1 }],
          discount,
          payments: [{ method: 'TARJETA', amountCents: 2000, reference: 'V-1' }],
        },
        sa.owner,
      ).expect(200)
    ).body as { sale: SaleDto };
    expect(r.sale).toMatchObject({
      discountCents: 300,
      totalCents: 2000,
      discountReason: 'Cliente frecuente',
    });
  });

  it('anular: solo el dueño; la prenda vuelve al stock y el dinero sale de la caja', async () => {
    await http()
      .post(`/api/sales/${firstSale.id}/void`)
      .set(bearer(sa.cashier))
      .send({ reason: 'Talla equivocada', refundMethod: 'EFECTIVO' })
      .expect(403);
    const v = (
      await http()
        .post(`/api/sales/${firstSale.id}/void`)
        .set(bearer(sa.owner))
        .send({ reason: 'Talla equivocada', refundMethod: 'EFECTIVO' })
        .expect(200)
    ).body as SaleDto;
    expect(v).toMatchObject({ status: 'ANULADA', voided: { refundMethod: 'EFECTIVO' } });
    await http()
      .post(`/api/sales/${firstSale.id}/void`)
      .set(bearer(sa.owner))
      .send({ reason: 'Otra vez', refundMethod: 'EFECTIVO' })
      .expect(409);
    const k = (await http().get(`/api/variants/${m}/kardex`).set(bearer(sa.owner)).expect(200))
      .body as KardexDto;
    expect(k.variant.stock).toBe(4);
    expect(k.moves[0]).toMatchObject({ kind: 'DEVOLUCION', quantity: 2 });
  });

  it('la caja suma ventas y descuenta la anulación; el cierre cuadra', async () => {
    const s = (await http().get('/api/cash-sessions/current').set(bearer(sa.cashier)).expect(200))
      .body as CashSessionDto;
    // Efectivo: 4600 vendido − 4600 devuelto. Tarjeta: 2000.
    expect(s.totalsByMethod).toEqual({ EFECTIVO: 0, TARJETA: 2000, TRANSFERENCIA: 0 });
    expect(s.expectedCashCents).toBe(1000);
    await http()
      .post(`/api/cash-sessions/${s.id}/close`)
      .set(bearer(sa.cashier))
      .send({ countedCashCents: 1000 })
      .expect(200);
  });

  it('el listado muestra las ventas; otra tienda no ve nada', async () => {
    const list = (await http().get('/api/sales').set(bearer(sa.cashier)).expect(200))
      .body as SaleListItemDto[];
    expect(list.map((s) => s.status)).toEqual(['VENDIDA', 'ANULADA']);
    expect(list[1]!.customerName).toBe('Lucía (consumidor final)');
    expect((await http().get('/api/sales').set(bearer(sb.cashier)).expect(200)).body).toEqual([]);
    await http().get(`/api/sales/${firstSale.id}`).set(bearer(sb.cashier)).expect(404);
  });
});
