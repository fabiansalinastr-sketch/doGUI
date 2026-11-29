import { BadRequestException, Injectable } from '@nestjs/common';
import {
  addDaysKey,
  averageCents,
  byWeekday,
  type CancellationDto,
  type CustomerIdType,
  type DailyRow,
  type DateRange,
  daysInRange,
  type DiscountDto,
  type DiscountType,
  fillDaily,
  fillHours,
  type HourRow,
  type LiveReportDto,
  localDateKey,
  type DeliveryReportDto,
  eachDay,
  maskIdentifier,
  type PayMethod,
  type PeriodReportDto,
  type KitchenReportDishDto,
  type KitchenReportDto,
  type RecurringCustomerDto,
  type StationLiveDto,
  type StationPrepDto,
  TIMEZONE,
  type TopDishDto,
  validateRange,
} from '@dogui/shared';
import { Prisma } from '@prisma/client';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';

/**
 * Reportes del panel del dueño.
 *
 * - Las agregaciones por día/hora se hacen en SQL con `AT TIME ZONE 'America/Guayaquil'`: así un
 *   cobro a las 23:30 de Ecuador (04:30 UTC del día siguiente) cuenta en el día correcto.
 * - Se usa `tp.raw`, que pasa el restaurantId del usuario: TODA tabla del FROM/JOIN debe filtrar
 *   por él (el test de aislamiento de reportes lo comprueba con dos restaurantes).
 * - Ventas = total cobrado (con IVA, servicio y descuento) de las cuentas PAGADAS, por fecha de
 *   cobro. Un pedido dividido cuenta una sola vez en "pedidos".
 */

const TZ = TIMEZONE;
const MINUTE = 60_000;

/** Postgres devuelve COUNT/SUM como bigint. */
const n = (v: bigint | number | null | undefined): number =>
  v === null || v === undefined ? 0 : Number(v);

interface Bounds {
  start: Date;
  end: Date;
}

@Injectable()
export class ReportsService {
  constructor(private readonly tp: TenantPrismaService) {}

  today(): string {
    return localDateKey(new Date(), TZ);
  }

  // ─────────────────────────── En vivo (hoy) ───────────────────────────

  async live(): Promise<LiveReportDto> {
    const now = new Date();
    const today = this.today();
    const day = await this.bounds({ from: today, to: today });
    const lastWeek = await this.bounds({ from: addDaysKey(today, -7), to: addDaysKey(today, -7) });
    const lastWeekNow = new Date(now.getTime() - 7 * 86_400_000);

    const [
      restaurant,
      sales,
      prev,
      byMethod,
      openOrders,
      openAmount,
      totalTables,
      stations,
      busyTables,
    ] = await Promise.all([
      this.tp.db.restaurant.findFirstOrThrow({ select: { kitchenAlertMinutes: true } }),
      this.sales(day),
      this.sales({ start: lastWeek.start, end: lastWeekNow }),
      this.byMethod(day),
      this.tp.db.order.groupBy({
        by: ['status'],
        where: { status: { in: ['ABIERTO', 'POR_COBRAR'] } },
        _count: { _all: true },
      }),
      this.tp.raw<{ cents: bigint | null }>(
        (rid) => Prisma.sql`
            SELECT SUM(i.quantity * i."unitPriceCents") AS cents
            FROM order_items i
            JOIN orders o ON o.id = i."orderId" AND o."restaurantId" = ${rid}::uuid
            WHERE i."restaurantId" = ${rid}::uuid
              AND o.status IN ('ABIERTO', 'POR_COBRAR')
              AND i.status <> 'CANCELADO'`,
      ),
      this.tp.db.diningTable.count({ where: { active: true, kind: 'MESA' } }),
      this.tp.db.station.findMany({
        where: { active: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: { id: true, name: true },
      }),
      // Mesas del salón ocupadas (los pedidos para llevar no ocupan mesa).
      this.tp.db.order.count({
        where: { status: { in: ['ABIERTO', 'POR_COBRAR'] }, table: { kind: 'MESA' } },
      }),
    ]);

    const alertMinutes = restaurant.kitchenAlertMinutes;
    const stationLive = await this.stationsLive(stations, day, now, alertMinutes);
    const count = (s: string) => openOrders.find((o) => o.status === s)?._count._all ?? 0;

    return {
      date: today,
      generatedAt: now.toISOString(),
      salesCents: sales.salesCents,
      orders: sales.orders,
      avgTicketCents: averageCents(sales.salesCents, sales.orders),
      guests: sales.guests,
      lastWeek: { salesCents: prev.salesCents, orders: prev.orders },
      byMethod,
      openOrders: count('ABIERTO') + count('POR_COBRAR'),
      awaitingPayment: count('POR_COBRAR'),
      occupiedTables: busyTables,
      totalTables,
      openAmountCents: n(openAmount[0]?.cents),
      kitchenAlertMinutes: alertMinutes,
      stations: stationLive,
    };
  }

  private async stationsLive(
    stations: { id: string; name: string }[],
    day: Bounds,
    now: Date,
    alertMinutes: number,
  ): Promise<StationLiveDto[]> {
    const lateBefore = new Date(now.getTime() - alertMinutes * MINUTE);
    const [inKitchen, prep] = await Promise.all([
      this.tp.raw<{
        stationId: string;
        pending: bigint | null;
        preparing: bigint | null;
        ready: bigint | null;
        late: bigint | null;
        oldest: Date | null;
      }>(
        (rid) => Prisma.sql`
          SELECT i."stationId",
            SUM(i.quantity) FILTER (WHERE i.status = 'PENDIENTE') AS pending,
            SUM(i.quantity) FILTER (WHERE i.status = 'EN_PREPARACION') AS preparing,
            SUM(i.quantity) FILTER (WHERE i.status = 'LISTO') AS ready,
            SUM(i.quantity) FILTER (WHERE i.status IN ('PENDIENTE', 'EN_PREPARACION')
                               AND i."createdAt" < ${lateBefore}) AS late,
            MIN(i."createdAt") FILTER (WHERE i.status IN ('PENDIENTE', 'EN_PREPARACION')) AS oldest
          FROM order_items i
          WHERE i."restaurantId" = ${rid}::uuid
            AND i.status IN ('PENDIENTE', 'EN_PREPARACION', 'LISTO')
          GROUP BY i."stationId"`,
      ),
      this.prepByStation(day),
    ]);
    return stations.map((s) => {
      const k = inKitchen.find((x) => x.stationId === s.id);
      const p = prep.get(s.id);
      return {
        stationId: s.id,
        name: s.name,
        pending: n(k?.pending),
        preparing: n(k?.preparing),
        ready: n(k?.ready),
        late: n(k?.late),
        oldestMinutes: k?.oldest
          ? Math.max(0, Math.floor((now.getTime() - k.oldest.getTime()) / MINUTE))
          : null,
        avgPrepMinutes: p?.avgPrepMinutes ?? null,
        preparedToday: p?.items ?? 0,
      };
    });
  }

  // ─────────────────────────── Periodo ───────────────────────────

  async period(range: DateRange): Promise<PeriodReportDto> {
    const today = this.today();
    const error = validateRange(range, today);
    if (error) throw new BadRequestException(error);

    const days = daysInRange(range);
    const b = await this.bounds(range);
    const prevBounds = await this.bounds({
      from: addDaysKey(range.from, -days),
      to: addDaysKey(range.from, -1),
    });

    const [
      sales,
      previous,
      byMethod,
      daily,
      hours,
      topDishes,
      prep,
      stations,
      customers,
      cancellations,
      discounts,
    ] = await Promise.all([
      this.sales(b),
      this.sales(prevBounds),
      this.byMethod(b),
      this.daily(b),
      this.hours(b),
      this.topDishes(b),
      this.prepByStation(b),
      this.tp.db.station.findMany({
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: { id: true, name: true, active: true },
      }),
      this.customers(b),
      this.cancellations(b),
      this.discounts(b),
    ]);

    const filled = fillDaily(range, daily);
    const stationPrep: StationPrepDto[] = stations
      .filter((s) => s.active || prep.has(s.id))
      .map((s) => ({
        stationId: s.id,
        name: s.name,
        items: prep.get(s.id)?.items ?? 0,
        avgPrepMinutes: prep.get(s.id)?.avgPrepMinutes ?? null,
      }));

    return {
      ...range,
      days,
      totals: {
        salesCents: sales.salesCents,
        orders: sales.orders,
        avgTicketCents: averageCents(sales.salesCents, sales.orders),
        guests: sales.guests,
        discountCents: discounts.totalCents,
        cancelledCents: cancellations.totalCents,
        cancelledItems: cancellations.count,
      },
      previous: { salesCents: previous.salesCents, orders: previous.orders },
      byMethod,
      daily: filled,
      byWeekday: byWeekday(range, filled),
      byHour: fillHours(hours),
      topDishes,
      stations: stationPrep,
      customers,
      cancellations: cancellations.rows,
      discounts: discounts.rows,
    };
  }

  // ─────────────────────────── Delivery ───────────────────────────

  /**
   * Pedidos online del periodo (tienda o restaurante, por fecha en que se hicieron): cuántos,
   * cuánto, por zona y por repartidor, y los tiempos promedio de cada etapa.
   */
  /**
   * Cocina del periodo: costo de comida estimado (receta × costo actual de cada ingrediente) de
   * los platos vendidos en pedidos cerrados, compras, mermas y diferencias de conteo.
   */
  async kitchen(range: DateRange): Promise<KitchenReportDto> {
    const error = validateRange(range, this.today());
    if (error) throw new BadRequestException(error);
    const b = await this.bounds(range);
    const r = await this.tp.db.restaurant.findFirstOrThrow({
      select: { ivaRateBp: true, pricesIncludeIva: true },
    });
    const [items, recipe, optionRecipe, purchases, waste, counts] = await Promise.all([
      this.tp.db.orderItem.findMany({
        where: {
          parentItemId: null,
          status: { not: 'CANCELADO' },
          order: { status: 'CERRADO', closedAt: { gte: b.start, lt: b.end } },
          dish: { systemKind: null },
        },
        select: {
          dishId: true,
          dishName: true,
          quantity: true,
          unitPriceCents: true,
          ivaRateBp: true,
          options: true,
        },
      }),
      this.tp.db.recipeItem.findMany({
        select: { dishId: true, quantity: true, ingredient: { select: { unitCost: true } } },
      }),
      this.tp.db.optionRecipeItem.findMany({
        select: {
          dishId: true,
          optionId: true,
          quantity: true,
          ingredient: { select: { unitCost: true } },
        },
      }),
      this.tp.db.ingredientPurchase.aggregate({
        where: { createdAt: { gte: b.start, lt: b.end } },
        _sum: { totalCents: true },
      }),
      this.tp.db.ingredientMovement.aggregate({
        where: { type: 'MERMA', createdAt: { gte: b.start, lt: b.end } },
        _sum: { valueCents: true },
      }),
      this.tp.db.kitchenCount.aggregate({
        where: { createdAt: { gte: b.start, lt: b.end } },
        _sum: { totalDiffCents: true },
      }),
    ]);

    const baseCost = new Map<string, number>();
    for (const x of recipe) {
      baseCost.set(x.dishId, (baseCost.get(x.dishId) ?? 0) + x.quantity * x.ingredient.unitCost);
    }
    const optionCost = new Map<string, number>();
    for (const x of optionRecipe) {
      const k = `${x.dishId}:${x.optionId}`;
      optionCost.set(k, (optionCost.get(k) ?? 0) + x.quantity * x.ingredient.unitCost);
    }

    type Acc = { name: string; quantity: number; net: number; cost: number; hasRecipe: boolean };
    const byDish = new Map<string, Acc>();
    for (const i of items) {
      const rate = i.ivaRateBp ?? r.ivaRateBp;
      const gross = i.unitPriceCents * i.quantity;
      const net = r.pricesIncludeIva ? (gross * 10_000) / (10_000 + rate) : gross;
      const hasRecipe = baseCost.has(i.dishId);
      const opts = Array.isArray(i.options) ? (i.options as unknown as { id: string }[]) : [];
      const unitCost =
        (baseCost.get(i.dishId) ?? 0) +
        opts.reduce((a, o) => a + (optionCost.get(`${i.dishId}:${o.id}`) ?? 0), 0);
      const acc = byDish.get(i.dishId) ?? {
        name: i.dishName,
        quantity: 0,
        net: 0,
        cost: 0,
        hasRecipe,
      };
      acc.quantity += i.quantity;
      acc.net += net;
      acc.cost += unitCost * i.quantity;
      byDish.set(i.dishId, acc);
    }

    const r2 = (n: number) => Math.round(n * 100) / 100;
    const dishes: KitchenReportDishDto[] = [...byDish.entries()].map(([dishId, a]) => ({
      dishId,
      name: a.name,
      quantity: a.quantity,
      netSalesCents: r2(a.net),
      costCents: a.hasRecipe ? r2(a.cost) : null,
      profitCents: a.hasRecipe ? r2(a.net - a.cost) : null,
      foodCostPct: a.hasRecipe && a.net > 0 ? Math.round((a.cost / a.net) * 1000) / 10 : null,
    }));
    const withRecipe = dishes.filter((d) => d.costCents !== null);
    const netSales = dishes.reduce((a, d) => a + d.netSalesCents, 0);
    const netWith = withRecipe.reduce((a, d) => a + d.netSalesCents, 0);
    const cost = withRecipe.reduce((a, d) => a + (d.costCents ?? 0), 0);

    return {
      ...range,
      netSalesCents: r2(netSales),
      netSalesWithRecipeCents: r2(netWith),
      costCents: r2(cost),
      foodCostPct: netWith > 0 ? Math.round((cost / netWith) * 1000) / 10 : null,
      grossProfitCents: r2(netWith - cost),
      coveragePct: netSales > 0 ? Math.round((netWith / netSales) * 1000) / 10 : null,
      purchasesCents: purchases._sum.totalCents ?? 0,
      wasteCents: r2(-(waste._sum.valueCents ?? 0)),
      countDiffCents: r2(counts._sum.totalDiffCents ?? 0),
      topProfit: [...withRecipe]
        .sort((a, b) => (b.profitCents ?? 0) - (a.profitCents ?? 0))
        .slice(0, 8),
      highCost: withRecipe
        .filter((d) => d.foodCostPct !== null)
        .sort((a, b) => (b.foodCostPct ?? 0) - (a.foodCostPct ?? 0))
        .slice(0, 5),
      withoutRecipe: dishes
        .filter((d) => d.costCents === null)
        .sort((a, b) => b.netSalesCents - a.netSalesCents)
        .map((d) => ({ dishId: d.dishId, name: d.name, quantity: d.quantity })),
    };
  }

  async delivery(range: DateRange): Promise<DeliveryReportDto> {
    const today = this.today();
    const error = validateRange(range, today);
    if (error) throw new BadRequestException(error);
    const b = await this.bounds(range);
    const r = await this.tp.db.restaurant.findFirstOrThrow({ select: { businessType: true } });
    const inPeriod = { createdAt: { gte: b.start, lt: b.end } };

    type Row = {
      createdAt: Date;
      status: string;
      delivery: string;
      zoneName: string | null;
      totalCents: number;
      shippingCents: number;
      departedAt: Date | null;
      deliveredAt: Date | null;
      driverName: string | null;
      acceptedAt: Date | null;
      readyAt: Date | null;
    };
    let rows: Row[];
    let onlineCents = 0;
    let totalCents = 0;

    if (r.businessType === 'TIENDA') {
      const [orders, sold, online] = await Promise.all([
        this.tp.db.storeOrder.findMany({
          where: inPeriod,
          include: { driver: { select: { name: true } } },
        }),
        this.tp.db.sale.aggregate({
          where: { status: 'VENDIDA', createdAt: { gte: b.start, lt: b.end } },
          _sum: { totalCents: true },
        }),
        this.tp.db.sale.aggregate({
          where: {
            status: 'VENDIDA',
            storeOrderId: { not: null },
            createdAt: { gte: b.start, lt: b.end },
          },
          _sum: { totalCents: true },
        }),
      ]);
      rows = orders.map((o) => ({
        ...o,
        driverName: o.driver?.name ?? null,
        acceptedAt: null,
        readyAt: null,
      }));
      totalCents = sold._sum.totalCents ?? 0;
      onlineCents = online._sum.totalCents ?? 0;
    } else {
      const paidInPeriod = { status: 'PAGADA' as const, paidAt: { gte: b.start, lt: b.end } };
      const [orders, paid, online] = await Promise.all([
        this.tp.db.webOrder.findMany({
          where: inPeriod,
          include: {
            driver: { select: { name: true } },
            order: {
              select: {
                openedAt: true,
                items: {
                  where: { status: { not: 'CANCELADO' }, dish: { systemKind: null } },
                  select: { readyAt: true },
                },
              },
            },
          },
        }),
        this.tp.db.bill.aggregate({ where: paidInPeriod, _sum: { totalCents: true } }),
        this.tp.db.bill.aggregate({
          where: { ...paidInPeriod, order: { webOrder: { isNot: null } } },
          _sum: { totalCents: true },
        }),
      ]);
      rows = orders.map((o) => {
        const ready = o.order?.items.map((i) => i.readyAt).filter((d): d is Date => !!d) ?? [];
        return {
          ...o,
          driverName: o.driver?.name ?? null,
          acceptedAt: o.order?.openedAt ?? null,
          // La cocina terminó cuando estuvo listo el último plato.
          readyAt:
            ready.length > 0 && ready.length === (o.order?.items.length ?? 0)
              ? new Date(Math.max(...ready.map((d) => d.getTime())))
              : null,
        };
      });
      totalCents = paid._sum.totalCents ?? 0;
      onlineCents = online._sum.totalCents ?? 0;
    }

    const delivered = rows.filter((o) => o.status === 'ENTREGADO');
    const avgMin = (pairs: [Date | null, Date | null][]): number | null => {
      const ms = pairs
        .filter((p): p is [Date, Date] => !!p[0] && !!p[1] && p[1] >= p[0])
        .map(([a, z]) => z.getTime() - a.getTime());
      return ms.length ? Math.round(ms.reduce((x, y) => x + y, 0) / ms.length / MINUTE) : null;
    };
    const revenue = delivered.reduce((s, o) => s + o.totalCents, 0);

    const daily = new Map<string, { orders: number; revenueCents: number }>();
    for (const o of rows) {
      const k = localDateKey(o.createdAt, TZ);
      const d = daily.get(k) ?? { orders: 0, revenueCents: 0 };
      d.orders += 1;
      if (o.status === 'ENTREGADO') d.revenueCents += o.totalCents;
      daily.set(k, d);
    }
    const zones = new Map<
      string,
      { orders: number; revenueCents: number; shippingCents: number }
    >();
    for (const o of delivered.filter((x) => x.delivery === 'ENVIO')) {
      const k = o.zoneName ?? 'Sin zona';
      const z = zones.get(k) ?? { orders: 0, revenueCents: 0, shippingCents: 0 };
      z.orders += 1;
      z.revenueCents += o.totalCents;
      z.shippingCents += o.shippingCents;
      zones.set(k, z);
    }
    const drivers = new Map<string, Row[]>();
    for (const o of delivered.filter((x) => x.delivery === 'ENVIO' && x.driverName)) {
      drivers.set(o.driverName!, [...(drivers.get(o.driverName!) ?? []), o]);
    }
    const shipped = delivered.filter((o) => o.delivery === 'ENVIO');

    return {
      ...range,
      days: daysInRange(range),
      totals: {
        orders: rows.length,
        delivered: delivered.length,
        cancelled: rows.filter((o) => o.status === 'CANCELADO').length,
        domicilio: shipped.length,
        retiro: delivered.length - shipped.length,
        revenueCents: revenue,
        shippingCents: delivered.reduce((s, o) => s + o.shippingCents, 0),
        avgTicketCents: averageCents(revenue, delivered.length),
      },
      times: {
        acceptMinutes: avgMin(rows.map((o) => [o.createdAt, o.acceptedAt])),
        prepMinutes: avgMin(rows.map((o) => [o.acceptedAt, o.readyAt])),
        roadMinutes: avgMin(shipped.map((o) => [o.departedAt, o.deliveredAt])),
        totalMinutes: avgMin(delivered.map((o) => [o.createdAt, o.deliveredAt])),
      },
      share: { onlineCents, totalCents },
      daily: eachDay(range).map((date) => ({
        date,
        ...(daily.get(date) ?? { orders: 0, revenueCents: 0 }),
      })),
      byZone: [...zones.entries()]
        .map(([zone, z]) => ({ zone, ...z }))
        .sort((a, z) => z.orders - a.orders),
      byDriver: [...drivers.entries()]
        .map(([name, list]) => ({
          name,
          deliveries: list.length,
          avgRoadMinutes: avgMin(list.map((o) => [o.departedAt, o.deliveredAt])),
        }))
        .sort((a, z) => z.deliveries - a.deliveries),
    };
  }

  // ─────────────────────────── Consultas ───────────────────────────

  /** Instantes (UTC) de inicio y fin de un periodo de días de Ecuador. */
  private async bounds(r: DateRange): Promise<Bounds> {
    const [row] = await this.tp.raw<Bounds>(
      () => Prisma.sql`
        SELECT (${r.from}::date::timestamp AT TIME ZONE ${TZ}) AS start,
               ((${r.to}::date + 1)::timestamp AT TIME ZONE ${TZ}) AS "end"`,
    );
    return row!;
  }

  private async sales(b: Bounds): Promise<{ salesCents: number; orders: number; guests: number }> {
    const [row] = await this.tp.raw<{
      sales: bigint | null;
      orders: bigint;
      guests: bigint | null;
    }>(
      (rid) => Prisma.sql`
        WITH paid AS (
          SELECT b."orderId", b."totalCents"
          FROM bills b
          WHERE b."restaurantId" = ${rid}::uuid
            AND b.status = 'PAGADA'
            AND b."paidAt" >= ${b.start} AND b."paidAt" < ${b.end}
        )
        SELECT (SELECT SUM("totalCents") FROM paid) AS sales,
               (SELECT COUNT(DISTINCT "orderId") FROM paid) AS orders,
               (SELECT SUM(o.guests) FROM orders o
                 WHERE o."restaurantId" = ${rid}::uuid
                   AND o.id IN (SELECT "orderId" FROM paid)) AS guests`,
    );
    return { salesCents: n(row?.sales), orders: n(row?.orders), guests: n(row?.guests) };
  }

  private async byMethod(b: Bounds): Promise<Record<PayMethod, number>> {
    const rows = await this.tp.raw<{ method: PayMethod; cents: bigint }>(
      (rid) => Prisma.sql`
        SELECT p.method::text AS method, SUM(p."amountCents") AS cents
        FROM payments p
        WHERE p."restaurantId" = ${rid}::uuid
          AND p."createdAt" >= ${b.start} AND p."createdAt" < ${b.end}
        GROUP BY p.method`,
    );
    const out: Record<PayMethod, number> = { EFECTIVO: 0, TARJETA: 0, TRANSFERENCIA: 0 };
    for (const r of rows) out[r.method] = n(r.cents);
    return out;
  }

  private async daily(b: Bounds): Promise<DailyRow[]> {
    const rows = await this.tp.raw<{ date: string; sales: bigint; orders: bigint }>(
      (rid) => Prisma.sql`
        SELECT to_char(b."paidAt" AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS date,
               SUM(b."totalCents") AS sales,
               COUNT(DISTINCT b."orderId") AS orders
        FROM bills b
        WHERE b."restaurantId" = ${rid}::uuid
          AND b.status = 'PAGADA'
          AND b."paidAt" >= ${b.start} AND b."paidAt" < ${b.end}
        GROUP BY 1`,
    );
    return rows.map((r) => ({ date: r.date, salesCents: n(r.sales), orders: n(r.orders) }));
  }

  private async hours(b: Bounds): Promise<HourRow[]> {
    const rows = await this.tp.raw<{ hour: number; sales: bigint; orders: bigint }>(
      (rid) => Prisma.sql`
        SELECT EXTRACT(HOUR FROM b."paidAt" AT TIME ZONE ${TZ})::int AS hour,
               SUM(b."totalCents") AS sales,
               COUNT(DISTINCT b."orderId") AS orders
        FROM bills b
        WHERE b."restaurantId" = ${rid}::uuid
          AND b.status = 'PAGADA'
          AND b."paidAt" >= ${b.start} AND b."paidAt" < ${b.end}
        GROUP BY 1
        ORDER BY 1`,
    );
    return rows.map((r) => ({ hour: r.hour, salesCents: n(r.sales), orders: n(r.orders) }));
  }

  /** Platos más vendidos de los pedidos cobrados (cerrados) en el periodo. */
  private async topDishes(b: Bounds, limit = 10): Promise<TopDishDto[]> {
    const rows = await this.tp.raw<{ dishId: string; name: string; qty: bigint; sales: bigint }>(
      (rid) => Prisma.sql`
        SELECT i."dishId", d.name, SUM(i.quantity) AS qty,
               SUM(i.quantity * i."unitPriceCents") AS sales
        FROM order_items i
        JOIN orders o ON o.id = i."orderId" AND o."restaurantId" = ${rid}::uuid
        JOIN dishes d ON d.id = i."dishId" AND d."restaurantId" = ${rid}::uuid
        WHERE i."restaurantId" = ${rid}::uuid
          AND i."parentItemId" IS NULL
          AND i.status <> 'CANCELADO'
          AND o.status = 'CERRADO'
          AND o."closedAt" >= ${b.start} AND o."closedAt" < ${b.end}
        GROUP BY i."dishId", d.name
        ORDER BY qty DESC, sales DESC, d.name
        LIMIT ${limit}`,
    );
    return rows.map((r) => ({
      dishId: r.dishId,
      name: r.name,
      quantity: n(r.qty),
      salesCents: n(r.sales),
    }));
  }

  /** Tiempo promedio de preparación: desde que el plato llega a cocina hasta "listo". */
  private async prepByStation(
    b: Bounds,
  ): Promise<Map<string, { items: number; avgPrepMinutes: number | null }>> {
    const rows = await this.tp.raw<{ stationId: string; items: bigint; avgSeconds: number | null }>(
      (rid) => Prisma.sql`
        SELECT i."stationId", SUM(i.quantity) AS items,
               AVG(EXTRACT(EPOCH FROM (i."readyAt" - i."createdAt")))::float8 AS "avgSeconds"
        FROM order_items i
        WHERE i."restaurantId" = ${rid}::uuid
          AND i."readyAt" IS NOT NULL
          AND i."readyAt" >= ${b.start} AND i."readyAt" < ${b.end}
        GROUP BY i."stationId"`,
    );
    return new Map(
      rows.map((r) => [
        r.stationId,
        {
          items: n(r.items),
          avgPrepMinutes: r.avgSeconds === null ? null : Math.round((r.avgSeconds / 60) * 10) / 10,
        },
      ]),
    );
  }

  private async customers(b: Bounds, limit = 10): Promise<PeriodReportDto['customers']> {
    const rows = await this.tp.raw<{
      id: string;
      name: string | null;
      idType: CustomerIdType;
      idNumber: string | null;
      phone: string | null;
      visits: bigint;
      sales: bigint;
      last: Date;
    }>(
      (rid) => Prisma.sql`
        SELECT c.id, c.name, c."idType"::text AS "idType", c."idNumber", c.phone,
               COUNT(DISTINCT b."orderId") AS visits,
               SUM(b."totalCents") AS sales,
               MAX(b."paidAt") AS last
        FROM bills b
        JOIN customers c ON c.id = b."customerId" AND c."restaurantId" = ${rid}::uuid
        WHERE b."restaurantId" = ${rid}::uuid
          AND b.status = 'PAGADA'
          AND b."paidAt" >= ${b.start} AND b."paidAt" < ${b.end}
          AND c."idType" <> 'CONSUMIDOR_FINAL'
        GROUP BY c.id
        ORDER BY visits DESC, sales DESC`,
    );
    const recurring = rows.filter((r) => n(r.visits) >= 2);
    const top: RecurringCustomerDto[] = recurring.slice(0, limit).map((r) => ({
      customerId: r.id,
      name: r.name?.trim() || 'Sin nombre',
      idType: r.idType,
      identifier: maskIdentifier(r.idNumber ?? r.phone ?? ''),
      visits: n(r.visits),
      salesCents: n(r.sales),
      lastVisitAt: r.last.toISOString(),
    }));
    return { identified: rows.length, recurring: recurring.length, top };
  }

  private async cancellations(
    b: Bounds,
    limit = 100,
  ): Promise<{ rows: CancellationDto[]; count: number; totalCents: number }> {
    const rows = await this.tp.raw<{
      id: string;
      at: Date;
      number: number;
      table: string;
      guest: string | null;
      dish: string;
      quantity: number;
      cents: number;
      reason: string | null;
      by: string | null;
      started: boolean;
    }>(
      (rid) => Prisma.sql`
        SELECT i.id, i."cancelledAt" AS at, o.number, t.name AS "table", o."guestName" AS guest, i."dishName" AS dish,
               i.quantity, i.quantity * i."unitPriceCents" AS cents, i."cancelReason" AS reason,
               u.name AS by, (i."preparingAt" IS NOT NULL) AS started
        FROM order_items i
        JOIN orders o ON o.id = i."orderId" AND o."restaurantId" = ${rid}::uuid
        JOIN dining_tables t ON t.id = o."tableId" AND t."restaurantId" = ${rid}::uuid
        LEFT JOIN users u ON u.id = i."cancelledById" AND u."restaurantId" = ${rid}::uuid
        WHERE i."restaurantId" = ${rid}::uuid
          AND i."parentItemId" IS NULL
          AND i.status = 'CANCELADO'
          AND i."cancelledAt" >= ${b.start} AND i."cancelledAt" < ${b.end}
        ORDER BY i."cancelledAt" DESC`,
    );
    return {
      count: rows.reduce((s, r) => s + r.quantity, 0),
      totalCents: rows.reduce((s, r) => s + n(r.cents), 0),
      rows: rows.slice(0, limit).map((r) => ({
        itemId: r.id,
        at: r.at.toISOString(),
        orderNumber: r.number,
        tableName: r.table,
        guestName: r.guest,
        dishName: r.dish,
        quantity: r.quantity,
        amountCents: n(r.cents),
        reason: r.reason ?? '',
        byName: r.by ?? '—',
        started: r.started,
      })),
    };
  }

  /**
   * Descuentos de cuentas cobradas en el periodo y de las que siguen abiertas (creadas en él).
   * El total suma solo los cobrados: un descuento en una cuenta sin cobrar aún puede cambiar.
   */
  private async discounts(
    b: Bounds,
    limit = 100,
  ): Promise<{ rows: DiscountDto[]; totalCents: number }> {
    const rows = await this.tp.raw<{
      id: string;
      at: Date;
      number: number;
      table: string;
      guest: string | null;
      type: DiscountType;
      value: number;
      cents: number;
      reason: string | null;
      by: string | null;
      paid: boolean;
    }>(
      (rid) => Prisma.sql`
        SELECT b.id, COALESCE(b."paidAt", b."createdAt") AS at, o.number, t.name AS "table", o."guestName" AS guest,
               b."discountType"::text AS type, b."discountValue" AS value,
               b."discountCents" AS cents, b."discountReason" AS reason, u.name AS by,
               (b.status = 'PAGADA') AS paid
        FROM bills b
        JOIN orders o ON o.id = b."orderId" AND o."restaurantId" = ${rid}::uuid
        JOIN dining_tables t ON t.id = o."tableId" AND t."restaurantId" = ${rid}::uuid
        LEFT JOIN users u ON u.id = b."discountById" AND u."restaurantId" = ${rid}::uuid
        WHERE b."restaurantId" = ${rid}::uuid
          AND b."discountCents" > 0
          AND b.status <> 'ANULADA'
          AND COALESCE(b."paidAt", b."createdAt") >= ${b.start}
          AND COALESCE(b."paidAt", b."createdAt") < ${b.end}
        ORDER BY at DESC`,
    );
    return {
      totalCents: rows.filter((r) => r.paid).reduce((s, r) => s + r.cents, 0),
      rows: rows.slice(0, limit).map((r) => ({
        billId: r.id,
        at: r.at.toISOString(),
        orderNumber: r.number,
        tableName: r.table,
        guestName: r.guest,
        type: r.type,
        value: r.value,
        discountCents: r.cents,
        reason: r.reason ?? '',
        byName: r.by ?? '—',
        paid: r.paid,
      })),
    };
  }
}
