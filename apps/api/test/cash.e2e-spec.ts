import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type BillingOverviewDto,
  type CashSessionDto,
  type InvoiceDto,
  type OrderDto,
  type PayBillResponse,
  type TableOverviewDto,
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

/** Cédula y RUC con dígito verificador válido (ficticios). */
const CEDULA = '1710034065';
const RUC = '1790011674001';

describe('Caja: cuentas, cobro y cierre (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());

  const dish = { sopa: '', carne: '' };
  const tables: string[] = [];

  async function openOrder(tableIdx: number, items: { dishId: string; quantity: number }[]) {
    const res = await http()
      .post('/api/orders')
      .set(bearer(sa.waiter))
      .send({
        clientId: randomUUID(),
        roundClientId: randomUUID(),
        tableId: tables[tableIdx],
        items: items.map((i) => ({ ...i, clientId: randomUUID() })),
      })
      .expect(201);
    return res.body as OrderDto;
  }

  const billing = async (orderId: string) =>
    (await http().get(`/api/orders/${orderId}/billing`).set(bearer(sa.cashier)).expect(200))
      .body as BillingOverviewDto;

  const createBills = (orderId: string, body: object, token = sa.cashier) =>
    http().post(`/api/orders/${orderId}/bills`).set(bearer(token)).send(body);

  const pay = (billId: string, body: object, token = sa.cashier) =>
    http().post(`/api/bills/${billId}/pay`).set(bearer(token)).send(body);

  const CF = { idType: 'CONSUMIDOR_FINAL' };

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'cajaA');
    b = await createTestRestaurant(prisma, 'cajaB');
    sa = await sessionsFor(app, a);
    sb = await sessionsFor(app, b);
    const post = (path: string, body: object) =>
      http()
        .post(path)
        .set(bearer(sa.owner))
        .send(body)
        .expect(201)
        .then((r) => r.body.id as string);
    const st = await post('/api/stations', { name: 'Cocina' });
    const cat = await post('/api/categories', { name: 'Todo' });
    // Precios con IVA incluido (15 %) y servicio 10 % (configuración por defecto).
    dish.sopa = await post('/api/dishes', {
      name: 'Sopa',
      stationId: st,
      categoryId: cat,
      priceCents: 550,
    });
    dish.carne = await post('/api/dishes', {
      name: 'Carne',
      stationId: st,
      categoryId: cat,
      priceCents: 1050,
    });
    for (let i = 1; i <= 5; i++)
      tables.push(await post('/api/tables', { name: `Mesa ${i}`, capacity: 4 }));
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  let session: CashSessionDto;
  let order1: OrderDto;

  it('sin caja abierta no se puede generar la cuenta ni cobrar', async () => {
    order1 = await openOrder(0, [
      { dishId: dish.sopa, quantity: 2 },
      { dishId: dish.carne, quantity: 1 },
    ]);
    const res = await createBills(order1.id, { mode: 'NINGUNA' }).expect(409);
    expect(res.body.message).toBe('La caja está cerrada. Ábrela antes de cobrar.');
    await http().get('/api/cash-sessions/current').set(bearer(sa.cashier)).expect(204);
  });

  it('abre la caja con monto inicial; no se puede abrir otra', async () => {
    session = (
      await http()
        .post('/api/cash-sessions/open')
        .set(bearer(sa.cashier))
        .send({ openingCents: 5000 })
        .expect(201)
    ).body;
    expect(session).toMatchObject({
      status: 'ABIERTA',
      openingCents: 5000,
      expectedCashCents: 5000,
    });
    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(sa.owner))
      .send({ openingCents: 0 })
      .expect(409);
  });

  it('el mesero no puede usar la caja', async () => {
    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(sa.waiter))
      .send({ openingCents: 0 })
      .expect(403);
    await http().get(`/api/orders/${order1.id}/billing`).set(bearer(sa.waiter)).expect(403);
  });

  it('cuenta única: subtotal, IVA, servicio y total; los cancelados no se cobran', async () => {
    // 2 × 5,50 + 10,50 = 21,50 → base 18,70 + IVA 2,80 + servicio 1,87 = 23,37
    const b1 = await billing(order1.id);
    expect(b1.totals).toMatchObject({
      grossCents: 2150,
      baseCents: 1870,
      ivaCents: 280,
      serviceCents: 187,
      totalCents: 2337,
    });

    const res = (await createBills(order1.id, { mode: 'NINGUNA' }).expect(200))
      .body as BillingOverviewDto;
    expect(res.bills).toHaveLength(1);
    expect(res.bills[0]).toMatchObject({ status: 'ABIERTA', totalCents: 2337, partsCount: 1 });
    expect(res.orderStatus).toBe('POR_COBRAR');
  });

  it('descuento: solo dueño o cajero, con motivo; se recalculan impuestos', async () => {
    const bill = (await billing(order1.id)).bills[0]!;
    await http()
      .post(`/api/bills/${bill.id}/discount`)
      .set(bearer(sa.waiter))
      .send({ type: 'PORCENTAJE', value: 1000, reason: 'Frecuente' })
      .expect(403);
    const noReason = await http()
      .post(`/api/bills/${bill.id}/discount`)
      .set(bearer(sa.cashier))
      .send({ type: 'PORCENTAJE', value: 1000 })
      .expect(400);
    expect(noReason.body.details.reason[0]).toMatch(/motivo/);

    const d = await http()
      .post(`/api/bills/${bill.id}/discount`)
      .set(bearer(sa.cashier))
      .send({ type: 'PORCENTAJE', value: 1000, reason: 'Cliente frecuente' })
      .expect(200);
    // 10 % de 21,50 = 2,15 → neto 19,35 → base 16,83 + IVA 2,52 + servicio 1,68 = 21,03
    expect(d.body).toMatchObject({
      discountCents: 215,
      baseCents: 1683,
      ivaCents: 252,
      serviceCents: 168,
      totalCents: 2103,
      discountReason: 'Cliente frecuente',
    });

    const tooMuch = await http()
      .post(`/api/bills/${bill.id}/discount`)
      .set(bearer(sa.cashier))
      .send({ type: 'MONTO', value: 99999, reason: 'Error' })
      .expect(400);
    expect(tooMuch.body.message).toMatch(/no puede superar el subtotal/);
  });

  it('el cobro debe sumar exactamente el total', async () => {
    const bill = (await billing(order1.id)).bills[0]!;
    const res = await pay(bill.id, {
      customer: CF,
      payments: [{ method: 'TARJETA', amountCents: 2000 }],
    }).expect(400);
    expect(res.body.message).toBe('Los pagos suman $20,00 y la cuenta es de $21,03.');
  });

  it('valida cédula y exige nombre para un cliente nuevo', async () => {
    const bill = (await billing(order1.id)).bills[0]!;
    const payments = [{ method: 'TARJETA', amountCents: 2103 }];
    const bad = await pay(bill.id, {
      customer: { idType: 'CEDULA', idNumber: '1710034066' },
      payments,
    }).expect(400);
    expect(bad.body.message).toMatch(/cédula no es válida/);
    const noName = await pay(bill.id, {
      customer: { idType: 'CEDULA', idNumber: CEDULA },
      payments,
    }).expect(400);
    expect(noName.body.message).toMatch(/escribe su nombre/);
  });

  let paid1: PayBillResponse;

  it('cobro mixto (efectivo con vuelto + tarjeta) con cédula: crea el cliente y emite comprobante', async () => {
    const bill = (await billing(order1.id)).bills[0]!;
    const res = await pay(bill.id, {
      customer: {
        idType: 'CEDULA',
        idNumber: CEDULA,
        name: 'Juan Pérez',
        email: 'JUAN@correo.test',
      },
      payments: [
        { method: 'EFECTIVO', amountCents: 1103, receivedCents: 2000 },
        { method: 'TARJETA', amountCents: 1000, reference: 'VOUCHER-123' },
      ],
    }).expect(200);
    paid1 = res.body;
    expect(paid1).toMatchObject({ changeCents: 897, orderClosed: true });
    expect(paid1.invoiceNumber).toBe('001-001-000000001');

    // La mesa queda libre.
    const overview = (await http().get('/api/tables/overview').set(bearer(sa.waiter)))
      .body as TableOverviewDto[];
    expect(overview.find((t) => t.id === tables[0])!.status).toBe('LIBRE');

    const inv = (
      await http().get(`/api/invoices/${paid1.invoiceId}`).set(bearer(sa.cashier)).expect(200)
    ).body as InvoiceDto;
    expect(inv.customer).toMatchObject({
      idType: 'CEDULA',
      idNumber: CEDULA,
      name: 'Juan Pérez',
      email: 'juan@correo.test',
    });
    expect(inv.totals.totalCents).toBe(2103);
    expect(inv.items.map((i) => i.dishName)).toEqual(['Sopa', 'Carne']);
    expect(inv.payments).toEqual([
      expect.objectContaining({
        method: 'EFECTIVO',
        amountCents: 1103,
        receivedCents: 2000,
        changeCents: 897,
      }),
      expect.objectContaining({ method: 'TARJETA', amountCents: 1000, reference: 'VOUCHER-123' }),
    ]);

    // Cobrar dos veces la misma cuenta no es posible.
    await pay(bill.id, {
      customer: CF,
      payments: [{ method: 'TARJETA', amountCents: 2103 }],
    }).expect(409);
  });

  it('el cliente se reutiliza en la siguiente visita (sin repetir datos)', async () => {
    const o = await openOrder(1, [{ dishId: dish.sopa, quantity: 1 }]);
    const ov = (await createBills(o.id, { mode: 'NINGUNA' }).expect(200))
      .body as BillingOverviewDto;
    await pay(ov.bills[0]!.id, {
      customer: { idType: 'CEDULA', idNumber: CEDULA },
      payments: [
        { method: 'TRANSFERENCIA', amountCents: ov.bills[0]!.totalCents, reference: 'TRF-1' },
      ],
    }).expect(200);
    const c = await http()
      .get(`/api/customers/lookup?q=${CEDULA}`)
      .set(bearer(sa.cashier))
      .expect(200);
    expect(c.body).toMatchObject({ name: 'Juan Pérez', visits: 2 });
    expect(await prisma.customer.count({ where: { restaurantId: a.id, idNumber: CEDULA } })).toBe(
      1,
    );
  });

  it('consumidor final sobre el límite ($50) se rechaza; con RUC se acepta', async () => {
    const o = await openOrder(2, [{ dishId: dish.carne, quantity: 5 }]); // 52,50 → total > 50
    const ov = (await createBills(o.id, { mode: 'NINGUNA' }).expect(200))
      .body as BillingOverviewDto;
    const bill = ov.bills[0]!;
    const payments = [{ method: 'TARJETA', amountCents: bill.totalCents }];
    const res = await pay(bill.id, { customer: CF, payments }).expect(400);
    expect(res.body.message).toBe(
      'Sobre $50,00 el comprobante debe llevar cédula o RUC del cliente.',
    );
    const phone = await pay(bill.id, {
      customer: { idType: 'TELEFONO', idNumber: '0991234567' },
      payments,
    }).expect(400);
    expect(phone.body.message).toMatch(/cédula o RUC/);
    await pay(bill.id, {
      customer: { idType: 'RUC', idNumber: RUC, name: 'Empresa S.A.' },
      payments,
    }).expect(200);
  });

  it('partes iguales: 3 partes que suman el total; la mesa se libera al cobrar la última', async () => {
    const o = await openOrder(3, [
      { dishId: dish.sopa, quantity: 2 },
      { dishId: dish.carne, quantity: 1 },
    ]);
    const ov = (await createBills(o.id, { mode: 'IGUALES', parts: 3 }).expect(200))
      .body as BillingOverviewDto;
    expect(ov.bills.map((x) => x.totalCents)).toEqual([779, 779, 779]);
    expect(ov.bills.reduce((s, x) => s + x.totalCents, 0)).toBe(2337);
    expect(ov.bills.every((x) => x.items.length === 2)).toBe(true); // cada parte detalla el consumo

    for (const [i, part] of ov.bills.entries()) {
      const r = await pay(part.id, {
        customer: CF,
        payments: [{ method: 'EFECTIVO', amountCents: part.totalCents, receivedCents: 1000 }],
      }).expect(200);
      expect(r.body.orderClosed).toBe(i === 2);
    }
    // Ya cobrada en parte, no se puede volver a dividir.
    await createBills(o.id, { mode: 'NINGUNA' }).expect(409);
  });

  it('por ítems: cada plato en una parte; validación de grupos', async () => {
    const o = await openOrder(4, [
      { dishId: dish.sopa, quantity: 1 },
      { dishId: dish.carne, quantity: 1 },
    ]);
    const [s, c] = o.items.map((i) => i.id);
    await createBills(o.id, { mode: 'ITEMS', groups: [[s!], [s!, c!]] }).expect(400);
    await createBills(o.id, { mode: 'ITEMS', groups: [[s!], []] }).expect(400);
    const ov = (await createBills(o.id, { mode: 'ITEMS', groups: [[s!], [c!]] }).expect(200))
      .body as BillingOverviewDto;
    expect(ov.bills.map((x) => [x.items.map((i) => i.dishName), x.totalCents])).toEqual([
      [['Sopa'], 598], // 5,50 → base 4,78 + IVA 0,72 + servicio 0,48
      [['Carne'], 1141],
    ]);
  });

  it('agregar platos con la cuenta generada (sin cobrar) rehace la división; con algo cobrado, no se permite', async () => {
    const ov = await billing(
      (
        await prisma.order.findFirstOrThrow({
          where: { tableId: tables[4], status: { not: 'CERRADO' } },
        })
      ).id,
    );
    await http()
      .post(`/api/orders/${ov.orderId}/rounds`)
      .set(bearer(sa.waiter))
      .send({
        clientId: randomUUID(),
        items: [{ clientId: randomUUID(), dishId: dish.sopa, quantity: 1 }],
      })
      .expect(201);
    const after = await billing(ov.orderId);
    expect(after.bills).toHaveLength(0);
    expect(after.items).toHaveLength(3);

    const nb = (await createBills(ov.orderId, { mode: 'IGUALES', parts: 2 }).expect(200))
      .body as BillingOverviewDto;
    await pay(nb.bills[0]!.id, {
      customer: CF,
      payments: [{ method: 'TARJETA', amountCents: nb.bills[0]!.totalCents }],
    }).expect(200);
    const blocked = await http()
      .post(`/api/orders/${ov.orderId}/rounds`)
      .set(bearer(sa.waiter))
      .send({
        clientId: randomUUID(),
        items: [{ clientId: randomUUID(), dishId: dish.sopa, quantity: 1 }],
      })
      .expect(409);
    expect(blocked.body.message).toMatch(/Ya se cobró una parte/);
  });

  it('cierre: no se cierra con cuentas sin cobrar', async () => {
    const res = await http()
      .post(`/api/cash-sessions/${session.id}/close`)
      .set(bearer(sa.cashier))
      .send({ countedCashCents: 0 })
      .expect(409);
    expect(res.body.message).toMatch(/1 cuenta\(s\) generadas sin cobrar/);
    const ov = await billing(
      (
        await prisma.order.findFirstOrThrow({
          where: { tableId: tables[4], status: { not: 'CERRADO' } },
        })
      ).id,
    );
    const open = ov.bills.find((x) => x.status === 'ABIERTA')!;
    await pay(open.id, {
      customer: CF,
      payments: [{ method: 'EFECTIVO', amountCents: open.totalCents }],
    }).expect(200);
  });

  it('cierre de caja: totales por método, esperado, contado y diferencia', async () => {
    const current = (
      await http().get('/api/cash-sessions/current').set(bearer(sa.cashier)).expect(200)
    ).body as CashSessionDto;
    const cashPaid = (
      await prisma.payment.aggregate({
        where: { cashSessionId: session.id, method: 'EFECTIVO' },
        _sum: { amountCents: true },
      })
    )._sum.amountCents!;
    expect(current.expectedCashCents).toBe(5000 + cashPaid);
    expect(current.totalsByMethod.EFECTIVO).toBe(cashPaid);

    const withDiff = await http()
      .post(`/api/cash-sessions/${session.id}/close`)
      .set(bearer(sa.cashier))
      .send({ countedCashCents: current.expectedCashCents - 50 })
      .expect(400);
    expect(withDiff.body.message).toMatch(/escribe una observación/);

    const closed = (
      await http()
        .post(`/api/cash-sessions/${session.id}/close`)
        .set(bearer(sa.cashier))
        .send({ countedCashCents: current.expectedCashCents - 50, notes: 'Faltan 50 centavos' })
        .expect(200)
    ).body as CashSessionDto;
    expect(closed).toMatchObject({
      status: 'CERRADA',
      countedCashCents: current.expectedCashCents - 50,
      differenceCents: -50,
    });

    // Con la caja cerrada no se cobra.
    const o = await openOrder(0, [{ dishId: dish.sopa, quantity: 1 }]);
    await createBills(o.id, { mode: 'NINGUNA' }).expect(409);
    const hist = (await http().get('/api/cash-sessions').set(bearer(sa.owner)).expect(200))
      .body as CashSessionDto[];
    expect(hist[0]).toMatchObject({ id: session.id, differenceCents: -50 });
  });

  it('los comprobantes son correlativos y sin huecos', async () => {
    const numbers = (
      await prisma.invoice.findMany({
        where: { restaurantId: a.id },
        orderBy: { sequential: 'asc' },
      })
    ).map((i) => i.sequential);
    expect(numbers).toEqual(Array.from({ length: numbers.length }, (_, i) => i + 1));
  });

  it('otro restaurante no ve ni cobra cuentas ajenas', async () => {
    await http().get(`/api/orders/${order1.id}/billing`).set(bearer(sb.cashier)).expect(404);
    await http().get(`/api/invoices/${paid1.invoiceId}`).set(bearer(sb.cashier)).expect(404);
    const c = await http().get(`/api/customers/lookup?q=${CEDULA}`).set(bearer(sb.cashier));
    expect(c.status).toBe(204);
  });

  it('se registran los eventos de caja', async () => {
    const types = new Set(
      (
        await prisma.domainEvent.findMany({ where: { restaurantId: a.id }, select: { type: true } })
      ).map((e) => e.type),
    );
    for (const t of [
      'caja.abierta',
      'caja.descuento_aplicado',
      'caja.pago_registrado',
      'caja.comprobante_emitido',
      'caja.cerrada',
    ]) {
      expect(types).toContain(t);
    }
  });
});
