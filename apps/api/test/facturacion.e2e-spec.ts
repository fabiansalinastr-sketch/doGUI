import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type BillDto,
  type BillingOverviewDto,
  type CashSessionDto,
  type CreditNoteDto,
  type InvoiceDto,
  type InvoiceListItemDto,
  type OrderDto,
  type PayBillResponse,
  type RestaurantSettingsDto,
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

/** Preparación para el SRI: datos tributarios, IVA por plato y notas de crédito. */
describe('Facturación: IVA por plato y notas de crédito (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let r: TestRestaurant;
  let s: Sessions;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  let table = '';
  const dish = { almuerzo: '', agua: '' };
  let bill: BillDto;
  let invoiceId = '';

  beforeAll(async () => {
    app = await bootApp();
    r = await createTestRestaurant(prisma, 'facturacion');
    s = await sessionsFor(app, r);
    const post = (path: string, body: object) =>
      http()
        .post(path)
        .set(bearer(s.owner))
        .send(body)
        .expect(201)
        .then((res) => res.body.id as string);
    const st = await post('/api/stations', { name: 'Cocina' });
    const cat = await post('/api/categories', { name: 'Todo' });
    table = await post('/api/tables', { name: 'Mesa 1', capacity: 4 });
    // Precios con IVA incluido; el almuerzo con la tarifa general (15 %) y el agua con 0 %.
    dish.almuerzo = await post('/api/dishes', {
      name: 'Almuerzo',
      stationId: st,
      categoryId: cat,
      priceCents: 1150,
    });
    dish.agua = await post('/api/dishes', {
      name: 'Agua',
      stationId: st,
      categoryId: cat,
      priceCents: 1000,
      ivaRateBp: 0,
    });
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [r.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('guarda los datos tributarios del restaurante', async () => {
    const res = (
      await http()
        .patch('/api/restaurant/settings')
        .set(bearer(s.owner))
        .send({
          taxRegime: 'RIMPE_EMPRENDEDOR',
          keepsAccounting: true,
          mainAddress: 'Av. Principal 123',
        })
        .expect(200)
    ).body as RestaurantSettingsDto;
    expect(res).toMatchObject({
      taxRegime: 'RIMPE_EMPRENDEDOR',
      keepsAccounting: true,
      mainAddress: 'Av. Principal 123',
      specialTaxpayer: null,
    });
    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(s.owner))
      .send({ taxRegime: 'OTRO' })
      .expect(400);
  });

  it('el plato acepta solo tarifas válidas de IVA', async () => {
    await http()
      .patch(`/api/dishes/${dish.agua}`)
      .set(bearer(s.owner))
      .send({ ivaRateBp: 1200 })
      .expect(400);
    const menu = (await http().get('/api/menu').set(bearer(s.waiter)).expect(200)).text;
    expect(menu).toContain('"ivaRateBp":0');
  });

  it('la cuenta calcula el IVA por tarifa y lo mantiene al aplicar un descuento', async () => {
    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(s.cashier))
      .send({ openingCents: 5000 })
      .expect(201);
    const order = (
      await http()
        .post('/api/orders')
        .set(bearer(s.waiter))
        .send({
          clientId: randomUUID(),
          roundClientId: randomUUID(),
          tableId: table,
          items: [
            { dishId: dish.almuerzo, quantity: 1, clientId: randomUUID() },
            { dishId: dish.agua, quantity: 1, clientId: randomUUID() },
          ],
        })
        .expect(201)
    ).body as OrderDto;
    const res = (
      await http()
        .post(`/api/orders/${order.id}/bills`)
        .set(bearer(s.cashier))
        .send({ mode: 'NINGUNA' })
        .expect(200)
    ).body as BillingOverviewDto;
    bill = res.bills[0]!;
    // 11,50 con 15 % → base 10,00 + IVA 1,50; 10,00 con 0 % → base 10,00. Servicio 10 % de 20,00.
    expect(bill.byRate).toEqual([
      { ivaRateBp: 1500, grossCents: 1150, baseCents: 1000, ivaCents: 150 },
      { ivaRateBp: 0, grossCents: 1000, baseCents: 1000, ivaCents: 0 },
    ]);
    expect(bill.totalCents).toBe(2350);

    // 10 % de 21,50 = 2,15, repartido 1,15 / 1,00 entre las tarifas.
    const d = (
      await http()
        .post(`/api/bills/${bill.id}/discount`)
        .set(bearer(s.cashier))
        .send({ type: 'PORCENTAJE', value: 1000, reason: 'Cliente frecuente' })
        .expect(200)
    ).body as BillDto;
    expect(d.byRate).toEqual([
      { ivaRateBp: 1500, grossCents: 1150, baseCents: 900, ivaCents: 135 },
      { ivaRateBp: 0, grossCents: 1000, baseCents: 900, ivaCents: 0 },
    ]);
    expect(d).toMatchObject({ discountCents: 215, ivaCents: 135, totalCents: 2115 });
    bill = d;
  });

  it('el comprobante lleva los datos tributarios y el desglose por tarifa', async () => {
    const paid = (
      await http()
        .post(`/api/bills/${bill.id}/pay`)
        .set(bearer(s.cashier))
        .send({
          payments: [{ method: 'EFECTIVO', amountCents: 2115, receivedCents: 2200 }],
          customer: { idType: 'CONSUMIDOR_FINAL' },
        })
        .expect(200)
    ).body as PayBillResponse;
    invoiceId = paid.invoiceId;
    const inv = (await http().get(`/api/invoices/${invoiceId}`).set(bearer(s.cashier)).expect(200))
      .body as InvoiceDto;
    expect(inv.restaurant).toMatchObject({
      mainAddress: 'Av. Principal 123',
      keepsAccounting: true,
      regimeLegend: 'CONTRIBUYENTE RÉGIMEN RIMPE',
    });
    expect(inv.totals.byRate).toHaveLength(2);
    expect(inv.creditNote).toBeNull();
  });

  it('solo el dueño anula con nota de crédito; la devolución sale de la caja', async () => {
    const body = { reason: 'Cobro duplicado', refundMethod: 'EFECTIVO' };
    await http()
      .post(`/api/invoices/${invoiceId}/credit-note`)
      .set(bearer(s.cashier))
      .send(body)
      .expect(403);
    await http()
      .post(`/api/invoices/${invoiceId}/credit-note`)
      .set(bearer(s.owner))
      .send({ reason: 'x', refundMethod: 'CHEQUE' })
      .expect(400);

    const note = (
      await http()
        .post(`/api/invoices/${invoiceId}/credit-note`)
        .set(bearer(s.owner))
        .send(body)
        .expect(201)
    ).body as CreditNoteDto;
    expect(note).toMatchObject({
      number: '001-001-000000001',
      amountCents: 2115,
      refundMethod: 'EFECTIVO',
      reason: 'Cobro duplicado',
    });
    // No se anula dos veces.
    await http()
      .post(`/api/invoices/${invoiceId}/credit-note`)
      .set(bearer(s.owner))
      .send(body)
      .expect(409);

    const inv = (await http().get(`/api/invoices/${invoiceId}`).set(bearer(s.cashier)).expect(200))
      .body as InvoiceDto;
    expect(inv.creditNote?.number).toBe('001-001-000000001');
    const dbBill = await prisma.bill.findUniqueOrThrow({ where: { id: bill.id } });
    expect(dbBill.status).toBe('ANULADA');

    // La caja: lo cobrado en efectivo vuelve a cero y lo esperado es el monto inicial.
    const cash = (await http().get('/api/cash-sessions/current').set(bearer(s.cashier)).expect(200))
      .body as CashSessionDto;
    expect(cash).toMatchObject({
      refundsCents: 2115,
      creditNotesCount: 1,
      expectedCashCents: 5000,
      totalCents: 0,
    });

    // La lista de comprobantes lo marca y la búsqueda lo encuentra por número.
    const list = (await http().get('/api/invoices?q=000000001').set(bearer(s.cashier)).expect(200))
      .body as InvoiceListItemDto[];
    expect(list).toEqual([
      expect.objectContaining({ id: invoiceId, creditNoteNumber: '001-001-000000001' }),
    ]);
    await http().get('/api/invoices').set(bearer(s.waiter)).expect(403);
  });
});
