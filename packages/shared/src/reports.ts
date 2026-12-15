import { type CustomerIdType, type DiscountType, type PayMethod } from './enums';

/**
 * Reportes del panel del dueño. Todas las fechas son días calendario en la hora de Ecuador
 * (America/Guayaquil) con formato YYYY-MM-DD; los instantes van en ISO (UTC).
 */

/** Periodos rápidos del panel. */
export const ReportPreset = {
  HOY: 'hoy',
  SIETE_DIAS: '7d',
  TREINTA_DIAS: '30d',
  NOVENTA_DIAS: '90d',
} as const;
export type ReportPreset = (typeof ReportPreset)[keyof typeof ReportPreset];

export const REPORT_PRESET_LABELS: Record<ReportPreset, string> = {
  hoy: 'Hoy',
  '7d': '7 días',
  '30d': '30 días',
  '90d': '90 días',
};

const PRESET_DAYS: Record<ReportPreset, number> = { hoy: 1, '7d': 7, '30d': 30, '90d': 90 };

/** Máximo de días que acepta un reporte (evita consultas desmedidas). */
export const MAX_REPORT_DAYS = 366;

export interface DateRange {
  from: string;
  to: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** ¿Es una fecha YYYY-MM-DD real (no 2026-02-30)? */
export function isDateKey(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Suma (o resta) días a una fecha YYYY-MM-DD. Aritmética de calendario, sin zona horaria. */
export function addDaysKey(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Días entre dos fechas, ambas incluidas (2026-11-01 → 2026-11-07 = 7). */
export function daysInRange(r: DateRange): number {
  const ms = Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

/** Fechas de un periodo, en orden. */
export function eachDay(r: DateRange): string[] {
  const n = daysInRange(r);
  return Array.from({ length: Math.max(n, 0) }, (_, i) => addDaysKey(r.from, i));
}

/** Periodo de un preset terminando hoy (hoy incluido). */
export function presetRange(preset: ReportPreset, today: string): DateRange {
  return { from: addDaysKey(today, -(PRESET_DAYS[preset] - 1)), to: today };
}

/** Valida un periodo pedido por el cliente. Devuelve el mensaje de error o null. */
export function validateRange(r: DateRange, today: string): string | null {
  if (!isDateKey(r.from) || !isDateKey(r.to))
    return 'Las fechas deben tener el formato AAAA-MM-DD.';
  if (r.from > r.to) return 'La fecha inicial es posterior a la final.';
  if (r.from > today) return 'El periodo empieza en el futuro.';
  if (daysInRange(r) > MAX_REPORT_DAYS)
    return `El periodo no puede pasar de ${MAX_REPORT_DAYS} días.`;
  return null;
}

/** Día de la semana ISO (1 = lunes … 7 = domingo) de una fecha YYYY-MM-DD. */
export function isoWeekday(dateKey: string): number {
  const d = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export const WEEKDAY_LABELS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;

/** Ticket promedio (redondeado) o 0 si no hubo pedidos. */
export function averageCents(totalCents: number, count: number): number {
  return count > 0 ? Math.round(totalCents / count) : 0;
}

export interface DailyRow {
  date: string;
  salesCents: number;
  orders: number;
}

/** Completa con ceros los días sin ventas, para que la serie no "salte" días. */
export function fillDaily(r: DateRange, rows: readonly DailyRow[]): DailyRow[] {
  const byDate = new Map(rows.map((x) => [x.date, x]));
  return eachDay(r).map((date) => byDate.get(date) ?? { date, salesCents: 0, orders: 0 });
}

export interface WeekdayRow {
  /** 1 = lunes … 7 = domingo. */
  weekday: number;
  salesCents: number;
  orders: number;
  /** Cuántas veces aparece ese día en el periodo (para promediar). */
  occurrences: number;
  /** Venta promedio de ese día de la semana. */
  avgSalesCents: number;
}

/**
 * Ventas por día de la semana. Se promedia por las veces que el día aparece en el periodo:
 * en 30 días hay 5 sábados y 4 lunes, así que comparar totales favorecería al sábado.
 */
export function byWeekday(r: DateRange, daily: readonly DailyRow[]): WeekdayRow[] {
  const rows = Array.from({ length: 7 }, (_, i) => ({
    weekday: i + 1,
    salesCents: 0,
    orders: 0,
    occurrences: 0,
    avgSalesCents: 0,
  }));
  const byDate = new Map(daily.map((x) => [x.date, x]));
  for (const date of eachDay(r)) {
    const row = rows[isoWeekday(date) - 1]!;
    row.occurrences += 1;
    const d = byDate.get(date);
    if (d) {
      row.salesCents += d.salesCents;
      row.orders += d.orders;
    }
  }
  for (const row of rows) row.avgSalesCents = averageCents(row.salesCents, row.occurrences);
  return rows;
}

export interface HourRow {
  /** 0–23, hora de Ecuador. */
  hour: number;
  salesCents: number;
  orders: number;
}

/** Horas con movimiento, completando con ceros los huecos intermedios (no los extremos). */
export function fillHours(rows: readonly HourRow[]): HourRow[] {
  if (rows.length === 0) return [];
  const byHour = new Map(rows.map((x) => [x.hour, x]));
  const min = Math.min(...rows.map((x) => x.hour));
  const max = Math.max(...rows.map((x) => x.hour));
  const out: HourRow[] = [];
  for (let h = min; h <= max; h++) out.push(byHour.get(h) ?? { hour: h, salesCents: 0, orders: 0 });
  return out;
}

// ─────────────────────────── DTOs ───────────────────────────

export interface StationLiveDto {
  stationId: string;
  name: string;
  pending: number;
  preparing: number;
  ready: number;
  /** Platos sin terminar que ya pasaron el tiempo de alerta de cocina. */
  late: number;
  /** Minutos que lleva esperando el plato más antiguo sin terminar (null si no hay). */
  oldestMinutes: number | null;
  /** Promedio de hoy: desde que llega a cocina hasta "listo". */
  avgPrepMinutes: number | null;
  preparedToday: number;
}

/** Lo que está pasando hoy, para la parte "en vivo" del panel. */
export interface LiveReportDto {
  date: string;
  generatedAt: string;
  salesCents: number;
  /** Pedidos con al menos una cuenta cobrada hoy. */
  orders: number;
  avgTicketCents: number;
  guests: number;
  /** Mismo día de la semana pasada, hasta la misma hora: para comparar. */
  lastWeek: { salesCents: number; orders: number };
  byMethod: Record<PayMethod, number>;
  openOrders: number;
  /** Mesas por cobrar (el mesero ya pidió la cuenta). */
  awaitingPayment: number;
  occupiedTables: number;
  totalTables: number;
  /** Consumo de los pedidos abiertos (precio de carta, sin cancelados). */
  openAmountCents: number;
  kitchenAlertMinutes: number;
  stations: StationLiveDto[];
}

export interface TopDishDto {
  dishId: string;
  name: string;
  quantity: number;
  /** Precio de carta × cantidad (antes de descuentos). */
  salesCents: number;
}

export interface StationPrepDto {
  stationId: string;
  name: string;
  items: number;
  avgPrepMinutes: number | null;
}

export interface RecurringCustomerDto {
  customerId: string;
  name: string;
  idType: CustomerIdType;
  /** Cédula/RUC o teléfono (enmascarado a medias). */
  identifier: string;
  visits: number;
  salesCents: number;
  lastVisitAt: string;
}

export interface CancellationDto {
  itemId: string;
  at: string;
  orderNumber: number;
  tableName: string;
  guestName: string | null;
  dishName: string;
  quantity: number;
  amountCents: number;
  reason: string;
  byName: string;
  /** ¿Cocina ya lo había empezado? */
  started: boolean;
}

export interface DiscountDto {
  billId: string;
  at: string;
  orderNumber: number;
  tableName: string;
  guestName: string | null;
  type: DiscountType;
  /** Centavos (MONTO) o puntos básicos (PORCENTAJE). */
  value: number;
  discountCents: number;
  reason: string;
  byName: string;
  paid: boolean;
}

export interface PeriodReportDto extends DateRange {
  days: number;
  totals: {
    salesCents: number;
    orders: number;
    avgTicketCents: number;
    guests: number;
    discountCents: number;
    cancelledCents: number;
    cancelledItems: number;
  };
  /** Mismo número de días justo antes, para comparar. */
  previous: { salesCents: number; orders: number };
  byMethod: Record<PayMethod, number>;
  daily: DailyRow[];
  byWeekday: WeekdayRow[];
  byHour: HourRow[];
  topDishes: TopDishDto[];
  stations: StationPrepDto[];
  customers: {
    /** Clientes identificados que compraron en el periodo. */
    identified: number;
    /** De esos, los que vinieron 2 veces o más. */
    recurring: number;
    top: RecurringCustomerDto[];
  };
  cancellations: CancellationDto[];
  discounts: DiscountDto[];
}

/** Oculta parte de una identificación: 1710034065 → 171•••4065. */
export function maskIdentifier(value: string): string {
  if (value.length <= 6) return value;
  return `${value.slice(0, 3)}${'•'.repeat(Math.min(value.length - 7, 6))}${value.slice(-4)}`;
}

// ─────────────────────────── Reporte de delivery ───────────────────────────

/** Pedidos online (tienda o restaurante) de un periodo, por fecha en que se hicieron. */
export interface DeliveryReportDto extends DateRange {
  days: number;
  totals: {
    /** Pedidos recibidos en el periodo (todos los estados). */
    orders: number;
    delivered: number;
    cancelled: number;
    /** Entregados por tipo. */
    domicilio: number;
    retiro: number;
    /** Monto de los entregados (lo que pagó el cliente) y lo cobrado por envío. */
    revenueCents: number;
    shippingCents: number;
    avgTicketCents: number;
  };
  /** Promedios en minutos (null = sin datos). Aceptar y preparar solo existen en restaurantes. */
  times: {
    acceptMinutes: number | null;
    prepMinutes: number | null;
    roadMinutes: number | null;
    totalMinutes: number | null;
  };
  /** Ventas online frente al total del negocio en el periodo (cobrado en caja). */
  share: { onlineCents: number; totalCents: number };
  daily: { date: string; orders: number; revenueCents: number }[];
  byZone: { zone: string; orders: number; revenueCents: number; shippingCents: number }[];
  byDriver: { name: string; deliveries: number; avgRoadMinutes: number | null }[];
}

// ─────────────────────────── Consolidado (varios locales) ───────────────────────────

/** Ventas de un local de la cuenta del dueño en el periodo. */
export interface ConsolidatedLocalDto {
  id: string;
  name: string;
  businessType: 'RESTAURANTE' | 'TIENDA';
  suspended: boolean;
  /** Restaurante: cuentas pagadas. Tienda: ventas no anuladas. */
  salesCents: number;
  /** Restaurante: pedidos cobrados. Tienda: ventas. */
  orders: number;
  avgTicketCents: number;
  byMethod: Record<PayMethod, number>;
}

export interface ConsolidatedDailyRow {
  date: string;
  salesCents: number;
  /** Ventas del día por local (id → centavos). */
  byLocal: Record<string, number>;
}

/** Reporte consolidado de todos los locales de la cuenta del dueño. */
export interface ConsolidatedReportDto extends DateRange {
  days: number;
  totals: { salesCents: number; orders: number; avgTicketCents: number };
  byMethod: Record<PayMethod, number>;
  locales: ConsolidatedLocalDto[];
  daily: ConsolidatedDailyRow[];
}
