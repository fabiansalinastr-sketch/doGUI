/**
 * Vendedores de doGui: comisionistas independientes. Cada uno tiene un código; el negocio que se
 * crea con ese código queda a su nombre y de ahí salen sus comisiones.
 */

/** Letras y números sin confusiones al dictarlos (sin 0/O, 1/I/L). */
export const SELLER_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const SELLER_CODE_RE = /^[A-Z0-9]{4,10}$/;

/** Código normalizado: mayúsculas, sin espacios ni guiones. */
export function normalizeSellerCode(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, '');
}

/** Prefijo del código a partir del nombre: hasta 3 letras, sin tildes. «Ana Pérez» → «ANA». */
export function sellerCodePrefix(name: string): string {
  const letters = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .replace(/[OIL]/g, '');
  return letters.slice(0, 3) || 'DG';
}

export interface SellerRef {
  id: string;
  name: string;
  code: string;
}

export interface SellerDto extends SellerRef {
  phone: string | null;
  email: string | null;
  idNumber: string | null;
  note: string | null;
  active: boolean;
  createdAt: string;
  stats: {
    /** Negocios a su nombre (todos). */
    businesses: number;
    /** En prueba gratis ahora. */
    trial: number;
    /** Con plan pagado al día o por vencer. */
    paying: number;
    /** Ingreso mensual de sus negocios que pagan (sin IVA; el anual cuenta 1/12). */
    mrrCents: number;
  };
}

export interface SellerRequest {
  name: string;
  phone?: string;
  email?: string;
  idNumber?: string;
  note?: string;
}

export interface SellerUpdateRequest extends Partial<SellerRequest> {
  active?: boolean;
}

export interface AssignSellerRequest {
  /** null = sin vendedor. */
  sellerId: string | null;
}

// ─────────────────────────── Comisiones ───────────────────────────

/** Venta nueva con plan mensual: $10. */
export const SALE_COMMISSION_CENTS = 1000;
/** Venta nueva con plan anual: $10 + 10 % de $200 = $30, de una vez. */
export const ANNUAL_SALE_COMMISSION_CENTS = 3000;
/** Por cada mes renovado (10 % de $20), del mes 2 al 12. */
export const RENEWAL_COMMISSION_CENTS = 200;
/** Meses pagados del negocio durante los que el vendedor cobra renovación. */
export const COMMISSION_MONTHS = 12;

export type CommissionKind = 'VENTA' | 'RENOVACION';

/**
 * Comisión de un pago según los meses que el negocio ya había pagado antes (de cualquier plan):
 * - primer pago: venta ($10 mensual, $30 anual);
 * - después: $2 por cada mes que cubra dentro de los primeros 12 meses pagados (un anual a mitad
 *   de año paga los meses que falten hasta el 12); desde el mes 13, nada.
 * Un mes sin pago no cuenta: la cuenta sigue cuando vuelve a pagar.
 */
export function commissionFor(
  plan: 'MENSUAL' | 'ANUAL',
  paidMonthsBefore: number,
): { kind: CommissionKind | null; cents: number } {
  if (paidMonthsBefore <= 0) {
    return {
      kind: 'VENTA',
      cents: plan === 'ANUAL' ? ANNUAL_SALE_COMMISSION_CENTS : SALE_COMMISSION_CENTS,
    };
  }
  const covered = plan === 'ANUAL' ? 12 : 1;
  const months = Math.max(0, Math.min(covered, COMMISSION_MONTHS - paidMonthsBefore));
  return months > 0
    ? { kind: 'RENOVACION', cents: months * RENEWAL_COMMISSION_CENTS }
    : { kind: null, cents: 0 };
}

export interface CommissionLineDto {
  paymentId: string;
  restaurantId: string;
  business: string;
  plan: 'MENSUAL' | 'ANUAL';
  kind: CommissionKind;
  /** Lo que pagó el cliente, sin IVA (base de la comisión). */
  baseCents: number;
  commissionCents: number;
  paidAt: string;
}

export interface SellerCommissionDto {
  seller: SellerRef & { active: boolean; idNumber: string | null; phone: string | null };
  sales: number;
  renewals: number;
  totalCents: number;
  /** Ya pagado a este vendedor por este mes. */
  paidCents: number;
  /** Lo que falta pagarle (total − pagado). */
  pendingCents: number;
  payouts: { id: string; amountCents: number; reference: string | null; createdAt: string }[];
  lines: CommissionLineDto[];
}

export interface CommissionReportDto {
  /** YYYY-MM (hora de Ecuador): pagos de clientes registrados en ese mes. */
  month: string;
  sellers: SellerCommissionDto[];
  totalCents: number;
  pendingCents: number;
}

export interface PaySellerRequest {
  sellerId: string;
  month: string;
  /** Nº de la transferencia al vendedor, etc. */
  reference?: string;
}
