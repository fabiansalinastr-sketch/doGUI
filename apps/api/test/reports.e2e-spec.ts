import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  addDaysKey,
  type LiveReportDto,
  localDateKey,
  type PeriodReportDto,
  TIMEZONE,
} from '@dogui/shared';
import { Prisma, PrismaClient } from '@prisma/client';
import request from 'supertest';
import { TenantContextMissingError } from '../src/tenancy/tenant-context';
import { TenantPrismaService } from '../src/tenancy/tenant-prisma.service';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

/** Instante de una hora local de Ecuador (UTC−5, sin horario de verano). */
const ec = (date: string, time: string) => new Date(`${date}T${time}:00-05:00`);

/**
 * Crea datos de ventas directamente en la base (sin pasar por la API), para controlar fechas
 * y horas exactas.
 */
async function buildFixture(prisma: PrismaClient, r: TestRestaurant, priceCents: number) {
  const rid = r.id;
  const station = await prisma.station.create({ data: { restaurantId: rid, name: 'Cocina' } });
  const category = await prisma.category.create({ data: { restaurantId: rid, name: 'Platos' } });
  const dish = await prisma.dish.create({
    data: {
      restaurantId: rid,
      categoryId: category.id,
      stationId: station.id,
      name: `Seco de chivo ${priceCents}`,
      priceCents,
    },
  });
  const table = await prisma.diningTable.create({ data: { restaurantId: rid, name: 'Mesa 1' } });
  const cash = await prisma.cashSession.create({
    data: { restaurantId: rid, openedById: r.cashier.id, openingCents: 0 },
  });
  const customer = await prisma.customer.create({
    data: { restaurantId: rid, idType: 'CEDULA', idNumber: '1710034065', name: 'Ana Morales' },
  });
  let number = 0;

  /** Pedido cobrado: 1 ítem, cuenta pagada en `paidAt`. */
  async function paidOrder(
    paidAt: Date,
    opts: { qty?: number; discountCents?: number; customer?: boolean; guests?: number } = {},
  ) {
    const qty = opts.qty ?? 1;
    const gross = qty * priceCents;
    const discount = opts.discountCents ?? 0;
    const openedAt = new Date(paidAt.getTime() - 40 * 60_000);
    const order = await prisma.order.create({
      data: {
        restaurantId: rid,
        clientId: randomUUID(),
        number: ++number,
        tableId: table.id,
        waiterId: r.waiter.id,
        status: 'CERRADO',
        guests: opts.guests ?? 2,
        openedAt,
        closedAt: paidAt,
      },
    });
    const round = await prisma.orderRound.create({
      data: {
        restaurantId: rid,
        orderId: order.id,
        clientId: randomUUID(),
        number: 1,
        sentAt: openedAt,
        sentById: r.waiter.id,
      },
    });
    await prisma.orderItem.create({
      data: {
        restaurantId: rid,
        orderId: order.id,
        roundId: round.id,
        clientId: randomUUID(),
        dishId: dish.id,
        stationId: station.id,
        dishName: dish.name,
        unitPriceCents: priceCents,
        quantity: qty,
        status: 'ENTREGADO',
        createdAt: openedAt,
        createdById: r.waiter.id,
        preparingAt: openedAt,
        readyAt: new Date(openedAt.getTime() + 12 * 60_000),
        deliveredAt: new Date(openedAt.getTime() + 14 * 60_000),
      },
    });
    const total = gross - discount;
    const bill = await prisma.bill.create({
      data: {
        restaurantId: rid,
        orderId: order.id,
        cashSessionId: cash.id,
        customerId: opts.customer ? customer.id : null,
        status: 'PAGADA',
        ivaRateBp: 1500,
        pricesIncludeIva: true,
        serviceRateBp: 0,
        grossCents: gross,
        discountType: discount ? 'MONTO' : null,
        discountValue: discount || null,
        discountCents: discount,
        discountReason: discount ? 'Cliente frecuente' : null,
        discountById: discount ? r.owner.id : null,
        baseCents: total,
        ivaCents: 0,
        serviceCents: 0,
        totalCents: total,
        createdAt: paidAt,
        paidAt,
        paidById: r.cashier.id,
      },
    });
    await prisma.payment.create({
      data: {
        restaurantId: rid,
        billId: bill.id,
        cashSessionId: cash.id,
        method: 'TARJETA',
        amountCents: total,
        createdById: r.cashier.id,
        createdAt: paidAt,
      },
    });
    return order;
  }

  /** Pedido abierto con un plato cancelado y otro en cocina desde hace `minutesAgo`. */
  async function openOrder(minutesAgo: number) {
    const sent = new Date(Date.now() - minutesAgo * 60_000);
    const order = await prisma.order.create({
      data: {
        restaurantId: rid,
        clientId: randomUUID(),
        number: ++number,
        tableId: table.id,
        waiterId: r.waiter.id,
        openedAt: sent,
      },
    });
    const round = await prisma.orderRound.create({
      data: {
        restaurantId: rid,
        orderId: order.id,
        clientId: randomUUID(),
        number: 1,
        sentAt: sent,
        sentById: r.waiter.id,
      },
    });
    const base = {
      restaurantId: rid,
      orderId: order.id,
      roundId: round.id,
      dishId: dish.id,
      stationId: station.id,
      dishName: dish.name,
      unitPriceCents: priceCents,
      createdAt: sent,
      createdById: r.waiter.id,
    };
    await prisma.orderItem.create({
      data: { ...base, clientId: randomUUID(), quantity: 2, status: 'PENDIENTE' },
    });
    await prisma.orderItem.create({
      data: {
        ...base,
        clientId: randomUUID(),
        quantity: 1,
        status: 'CANCELADO',
        cancelledAt: new Date(),
        cancelledById: r.owner.id,
        cancelReason: 'El cliente cambió de opinión',
      },
    });
  }

  return { station, dish, paidOrder, openOrder };
}

describe('Reportes del panel (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let tokensA: Awaited<ReturnType<typeof sessionsFor>>;
  let tokensB: Awaited<ReturnType<typeof sessionsFor>>;
  const today = localDateKey(new Date(), TIMEZONE);
  const d3 = addDaysKey(today, -3);
  const d2 = addDaysKey(today, -2);
  const http = () => request(app.getHttpServer());
  const get = <T>(path: string, token: string, status = 200) =>
    http()
      .get(`/api${path}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(status)
      .then((res) => res.body as T);

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'reportes-a');
    b = await createTestRestaurant(prisma, 'reportes-b');
    tokensA = await sessionsFor(app, a);
    tokensB = await sessionsFor(app, b);

    const fa = await buildFixture(prisma, a, 1000);
    // d3 a las 23:30 de Ecuador = 04:30 UTC de d2: debe contar en d3.
    await fa.paidOrder(ec(d3, '23:30'), { customer: true, guests: 3 });
    await fa.paidOrder(ec(d3, '13:10'), { qty: 2, discountCents: 300 });
    await fa.paidOrder(ec(d2, '13:45'), { customer: true });
    await fa.openOrder(30);

    // Restaurante B: ventas grandes los mismos días; nunca deben aparecer en A.
    const fb = await buildFixture(prisma, b, 99_900);
    await fb.paidOrder(ec(d3, '12:00'), { customer: true });
    await fb.paidOrder(ec(d2, '12:00'), { customer: true });
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('ventas por día en hora de Ecuador (un cobro a las 23:30 no pasa al día siguiente)', async () => {
    const rep = await get<PeriodReportDto>(`/reports/period?from=${d3}&to=${d2}`, tokensA.owner);
    expect(rep.days).toBe(2);
    expect(rep.daily).toEqual([
      { date: d3, salesCents: 1000 + 1700, orders: 2 },
      { date: d2, salesCents: 1000, orders: 1 },
    ]);
    expect(rep.totals).toMatchObject({
      salesCents: 3700,
      orders: 3,
      avgTicketCents: 1233,
      guests: 7,
      discountCents: 300,
    });
    expect(rep.byMethod).toEqual({ EFECTIVO: 0, TARJETA: 3700, TRANSFERENCIA: 0 });
    // Horas locales: 13 (dos cobros) y 23 (huecos intermedios en cero).
    expect(rep.byHour[0]).toEqual({ hour: 13, salesCents: 2700, orders: 2 });
    expect(rep.byHour.at(-1)).toEqual({ hour: 23, salesCents: 1000, orders: 1 });
    expect(rep.byHour).toHaveLength(11);
  });

  it('platos, tiempos de cocina, clientes recurrentes y descuentos', async () => {
    const rep = await get<PeriodReportDto>(`/reports/period?from=${d3}&to=${d2}`, tokensA.owner);
    expect(rep.topDishes).toEqual([
      expect.objectContaining({ name: 'Seco de chivo 1000', quantity: 4, salesCents: 4000 }),
    ]);
    expect(rep.stations).toEqual([
      expect.objectContaining({ name: 'Cocina', items: 4, avgPrepMinutes: 12 }),
    ]);
    expect(rep.customers).toMatchObject({ identified: 1, recurring: 1 });
    expect(rep.customers.top[0]).toMatchObject({
      name: 'Ana Morales',
      identifier: '171•••4065',
      visits: 2,
      salesCents: 2000,
    });
    expect(rep.discounts).toEqual([
      expect.objectContaining({ discountCents: 300, reason: 'Cliente frecuente', paid: true }),
    ]);
  });

  it('en vivo: pedidos abiertos, platos atrasados y cancelaciones de hoy', async () => {
    const live = await get<LiveReportDto>('/reports/live', tokensA.owner);
    expect(live).toMatchObject({
      date: today,
      openOrders: 1,
      occupiedTables: 1,
      totalTables: 1,
      openAmountCents: 2000, // 2 × 10,00 (el cancelado no cuenta)
      kitchenAlertMinutes: 15,
    });
    expect(live.stations[0]).toMatchObject({ pending: 2, late: 2 });
    expect(live.stations[0]!.oldestMinutes).toBeGreaterThanOrEqual(29);

    const rep = await get<PeriodReportDto>(
      `/reports/period?from=${today}&to=${today}`,
      tokensA.owner,
    );
    expect(rep.cancellations).toEqual([
      expect.objectContaining({
        dishName: 'Seco de chivo 1000',
        amountCents: 1000,
        reason: 'El cliente cambió de opinión',
        byName: a.owner.name,
        started: false,
      }),
    ]);
    expect(rep.totals).toMatchObject({ cancelledItems: 1, cancelledCents: 1000 });
  });

  it('aislamiento: cada dueño ve solo su restaurante', async () => {
    const repB = await get<PeriodReportDto>(`/reports/period?from=${d3}&to=${d2}`, tokensB.owner);
    expect(repB.totals.salesCents).toBe(2 * 99_900);
    expect(repB.topDishes.map((d) => d.name)).toEqual(['Seco de chivo 99900']);
    expect(repB.discounts).toEqual([]);
    const liveB = await get<LiveReportDto>('/reports/live', tokensB.owner);
    expect(liveB).toMatchObject({ openOrders: 0, openAmountCents: 0 });
    expect(liveB.stations[0]).toMatchObject({ pending: 0, late: 0 });
  });

  it('solo el dueño accede a los reportes', async () => {
    for (const t of [tokensA.cashier, tokensA.waiter, tokensA.cook]) {
      await get('/reports/live', t, 403);
      await get(`/reports/period?from=${d3}&to=${d2}`, t, 403);
    }
    await http().get('/api/reports/live').expect(401);
  });

  it('valida el periodo', async () => {
    await get(`/reports/period?from=${d2}&to=${d3}`, tokensA.owner, 400);
    await get(
      `/reports/period?from=${addDaysKey(today, 1)}&to=${addDaysKey(today, 2)}`,
      tokensA.owner,
      400,
    );
    await get('/reports/period?from=ayer&to=hoy', tokensA.owner, 400);
    await get(`/reports/period?from=2020-01-01&to=${today}`, tokensA.owner, 400);
  });
});

describe('SQL crudo con restaurante', () => {
  it('falla sin usuario en contexto (cerrado por defecto)', async () => {
    const app = await bootApp();
    try {
      const tp = app.get(TenantPrismaService);
      expect(() => tp.raw(() => Prisma.sql`SELECT 1`)).toThrow(TenantContextMissingError);
    } finally {
      await app.close();
    }
  });
});
