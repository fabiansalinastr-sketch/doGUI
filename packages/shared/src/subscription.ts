/**
 * Suscripción de cada negocio a doGui: $20 + IVA al mes o $200 + IVA al año, con 15 días de prueba
 * al crearlo desde la plataforma. Al vencer sin pago, el negocio se suspende solo; al registrar el
 * pago, vuelve a funcionar. Un negocio sin plan (los que ya usaban doGui) nunca se suspende solo.
 */

export const SUBSCRIPTION_PLANS = ['PRUEBA', 'MENSUAL', 'ANUAL'] as const;
export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];
export type PaidPlan = Exclude<SubscriptionPlan, 'PRUEBA'>;

/** Precio sin IVA, en centavos. */
export const PLAN_PRICE_CENTS: Record<PaidPlan, number> = { MENSUAL: 2000, ANUAL: 20000 };
/** Meses que cubre cada pago. */
export const PLAN_MONTHS: Record<PaidPlan, number> = { MENSUAL: 1, ANUAL: 12 };
export const PLAN_LABELS: Record<SubscriptionPlan, string> = {
  PRUEBA: 'Prueba gratis',
  MENSUAL: 'Mensual',
  ANUAL: 'Anual',
};
/** IVA de la suscripción (15%), en puntos básicos. */
export const SUBSCRIPTION_IVA_BP = 1500;
export const TRIAL_DAYS = 15;
/** Días antes del vencimiento en que se avisa al dueño. */
export const REMINDER_DAYS = 5;
/** Motivo con que se suspende un negocio por falta de pago (al pagar se reactiva solo). */
export const SUSPENSION_POR_PAGO = 'Plan vencido sin pago';
/** Motivo con que queda suspendido un negocio archivado (al restaurarlo se quita). */
export const SUSPENSION_ARCHIVADO = 'Negocio archivado';

export const PAYMENT_METHODS = ['TRANSFERENCIA', 'EFECTIVO', 'TARJETA', 'OTRO'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  TRANSFERENCIA: 'Transferencia',
  EFECTIVO: 'Efectivo',
  TARJETA: 'Tarjeta',
  OTRO: 'Otro',
};

/** SIN_PLAN = no se cobra ni se suspende solo (negocios anteriores a los planes). */
export type SubscriptionStatus = 'SIN_PLAN' | 'PRUEBA' | 'AL_DIA' | 'POR_VENCER' | 'VENCIDO';
export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = {
  SIN_PLAN: 'Sin plan',
  PRUEBA: 'En prueba',
  AL_DIA: 'Al día',
  POR_VENCER: 'Por vencer',
  VENCIDO: 'Vencido',
};

export interface SubscriptionDto {
  plan: SubscriptionPlan | null;
  /** Hasta cuándo está pagado (o dura la prueba). null = sin plan. */
  paidUntil: string | null;
  status: SubscriptionStatus;
  /** Días que faltan para vencer (negativo si ya venció); null sin plan. */
  daysLeft: number | null;
}

const DAY_MS = 86_400_000;

export function subscriptionOf(
  plan: string | null,
  paidUntil: Date | string | null,
  now: Date = new Date(),
): SubscriptionDto {
  if (!plan || !paidUntil)
    return { plan: null, paidUntil: null, status: 'SIN_PLAN', daysLeft: null };
  const until = new Date(paidUntil);
  const ms = until.getTime() - now.getTime();
  const daysLeft = Math.ceil(ms / DAY_MS);
  const p = (SUBSCRIPTION_PLANS as readonly string[]).includes(plan)
    ? (plan as SubscriptionPlan)
    : 'MENSUAL';
  const status: SubscriptionStatus =
    ms <= 0
      ? 'VENCIDO'
      : p === 'PRUEBA'
        ? 'PRUEBA'
        : daysLeft <= REMINDER_DAYS
          ? 'POR_VENCER'
          : 'AL_DIA';
  return { plan: p, paidUntil: until.toISOString(), status, daysLeft };
}

/** Precio de un pago: base sin IVA, IVA y total, en centavos. */
export function planCharge(plan: PaidPlan): {
  baseCents: number;
  ivaCents: number;
  totalCents: number;
} {
  const baseCents = PLAN_PRICE_CENTS[plan];
  const ivaCents = Math.round((baseCents * SUBSCRIPTION_IVA_BP) / 10_000);
  return { baseCents, ivaCents, totalCents: baseCents + ivaCents };
}

/**
 * Nuevo vencimiento al pagar: se suma desde el vencimiento actual si aún no pasó (no se pierden
 * días de prueba ni de un pago adelantado), o desde ahora si ya venció o no había plan.
 * Meses de calendario: del 31 de enero + 1 mes = 28/29 de febrero.
 */
export function extendPaidUntil(
  current: Date | null,
  plan: PaidPlan,
  now: Date = new Date(),
): {
  start: Date;
  end: Date;
} {
  const start = current && current.getTime() > now.getTime() ? new Date(current) : new Date(now);
  // El mes se cuenta sobre la fecha de Ecuador (UTC−5, sin horario de verano): un pago del 30 de
  // noviembre a las 21:00 vence el 30 de diciembre, no el 31 (que sería la fecha UTC + 1 mes).
  const local = new Date(start.getTime() - EC_OFFSET_MS);
  return { start, end: new Date(addMonths(local, PLAN_MONTHS[plan]).getTime() + EC_OFFSET_MS) };
}

const EC_OFFSET_MS = 5 * 3_600_000;

export function addMonths(d: Date, months: number): Date {
  const out = new Date(d);
  const day = out.getUTCDate();
  out.setUTCDate(1);
  out.setUTCMonth(out.getUTCMonth() + months);
  const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(day, last));
  return out;
}

/** Ingreso mensual recurrente (sin IVA) de un plan: el anual cuenta 1/12. */
export function monthlyRecurringCents(plan: SubscriptionPlan | null): number {
  if (plan === 'MENSUAL') return PLAN_PRICE_CENTS.MENSUAL;
  if (plan === 'ANUAL') return Math.round(PLAN_PRICE_CENTS.ANUAL / 12);
  return 0;
}

export interface SubscriptionPaymentDto {
  id: string;
  plan: PaidPlan;
  baseCents: number;
  ivaCents: number;
  totalCents: number;
  periodStart: string;
  periodEnd: string;
  method: PaymentMethod;
  reference: string | null;
  note: string | null;
  adminEmail: string | null;
  /** Comisión que este pago generó al vendedor del negocio (0 = ninguna). */
  commissionCents: number;
  /** Factura electrónica de doGui por este pago (null = no se emitió). */
  invoice: SubscriptionInvoiceDto | null;
  createdAt: string;
}

export interface SubscriptionInvoiceDto {
  docId: string;
  /** 001-001-000000123 */
  number: string;
  /** PENDIENTE | RECIBIDA | AUTORIZADO | DEVUELTA | NO_AUTORIZADO */
  status: string;
  environment: 'PRUEBAS' | 'PRODUCCION';
  authorizedAt: string | null;
  emailedAt: string | null;
  emailTo: string | null;
}

export interface RegisterPaymentRequest {
  plan: PaidPlan;
  method: PaymentMethod;
  /** Nº de comprobante de la transferencia, etc. */
  reference?: string;
  note?: string;
}

export interface RegisterPaymentResponse {
  payment: SubscriptionPaymentDto;
  subscription: SubscriptionDto;
  /** Se reactivó porque estaba suspendido por falta de pago. */
  reactivated: boolean;
  /** Por qué no se emitió la factura (null = se emitió o se está emitiendo). */
  invoiceNotice: string | null;
}

/** Cuenta de doGui que factura las suscripciones y si está lista para emitir. */
export interface BillingIssuerDto {
  issuer: {
    id: string;
    name: string;
    ruc: string | null;
    /** APAGADO | PRUEBAS | PRODUCCION */
    environment: string;
    hasCert: boolean;
    /** Lo que falta para poder facturar (vacío = lista). */
    problems: string[];
  } | null;
}

/** Fijar el vencimiento a mano (cortesía, prueba más larga) o quitar el plan (paidUntil null). */
export interface SetPaidUntilRequest {
  /** YYYY-MM-DD (fin de ese día en Ecuador) o null para quitar el plan. */
  paidUntil: string | null;
}
