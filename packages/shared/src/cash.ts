import { type BillTotals, BillingError } from './billing';
import { type CustomerIdType, type PayMethod, type SplitMode } from './enums';

/** Caja: división de cuentas, vuelto, cierre y contratos HTTP. */

/**
 * Divide una cuenta en `parts` partes iguales. Garantiza que:
 *  - la suma de cada componente de las partes es exactamente el de la cuenta completa
 *    (el efectivo esperado y los reportes cuadran al centavo);
 *  - cada parte es coherente por sí sola: neto = bruto − descuento, total = base + IVA + servicio,
 *    y si los precios incluyen IVA, base + IVA = neto.
 * Lo que se reparte en partes iguales es el TOTAL (lo que paga cada persona difiere como mucho
 * en 1 centavo); IVA, servicio y descuento también se reparten y la base sale por diferencia.
 * Los centavos sobrantes van a las primeras partes.
 */
export function splitEqual(t: BillTotals, parts: number, pricesIncludeIva: boolean): BillTotals[] {
  if (!Number.isInteger(parts) || parts < 1 || parts > 50) {
    throw new BillingError('El número de partes debe estar entre 1 y 50');
  }
  const share = (v: number) =>
    Array.from({ length: parts }, (_, i) => Math.floor(v / parts) + (i < v % parts ? 1 : 0));
  const total = share(t.totalCents);
  const iva = share(t.ivaCents);
  const service = share(t.serviceCents);
  const discount = share(t.discountCents);
  return total.map((tot, i) => {
    const base = tot - iva[i]! - service[i]!;
    // Con IVA incluido, el neto (lo que suman los precios del menú) es base + IVA.
    const net = pricesIncludeIva ? base + iva[i]! : base;
    return {
      grossCents: net + discount[i]!,
      discountCents: discount[i]!,
      netCents: net,
      baseCents: base,
      ivaCents: iva[i]!,
      serviceCents: service[i]!,
      totalCents: tot,
    };
  });
}

/** Vuelto de un pago en efectivo. */
export function cashChange(amountCents: number, receivedCents: number): number {
  if (receivedCents < amountCents) {
    throw new BillingError('El efectivo recibido es menor que el monto a pagar');
  }
  return receivedCents - amountCents;
}

export type TotalsByMethod = Record<PayMethod, number>;

/** Resumen de una caja: totales por método y efectivo que debería haber en el cajón. */
export function summarizeCash(
  openingCents: number,
  payments: readonly { method: PayMethod; amountCents: number }[],
): { totalsByMethod: TotalsByMethod; expectedCashCents: number; totalCents: number } {
  const totalsByMethod: TotalsByMethod = { EFECTIVO: 0, TARJETA: 0, TRANSFERENCIA: 0 };
  for (const p of payments) totalsByMethod[p.method] += p.amountCents;
  return {
    totalsByMethod,
    // El vuelto ya está descontado: `amountCents` es lo aplicado a la cuenta, no lo recibido.
    expectedCashCents: openingCents + totalsByMethod.EFECTIVO,
    totalCents: totalsByMethod.EFECTIVO + totalsByMethod.TARJETA + totalsByMethod.TRANSFERENCIA,
  };
}

// ─────────────────────────── Contratos HTTP ───────────────────────────

export interface CashSessionDto {
  id: string;
  status: 'ABIERTA' | 'CERRADA';
  openedAt: string;
  openedByName: string;
  openingCents: number;
  closedAt: string | null;
  closedByName: string | null;
  totalsByMethod: TotalsByMethod;
  totalCents: number;
  expectedCashCents: number;
  countedCashCents: number | null;
  differenceCents: number | null;
  paymentsCount: number;
  billsPaid: number;
  /** Cuentas generadas en esta caja que aún no se cobran (impiden cerrar). */
  billsOpen: number;
  notes: string | null;
}

export interface BillItemDto {
  id: string;
  dishName: string;
  quantity: number;
  unitPriceCents: number;
  status: string;
}

export interface PaymentDto {
  id: string;
  method: PayMethod;
  amountCents: number;
  receivedCents: number | null;
  changeCents: number | null;
  reference: string | null;
}

export interface BillDto extends BillTotals {
  id: string;
  orderId: string;
  status: 'ABIERTA' | 'PAGADA' | 'ANULADA';
  splitMode: SplitMode;
  partNumber: number;
  partsCount: number;
  discountType: 'MONTO' | 'PORCENTAJE' | null;
  discountValue: number | null;
  discountReason: string | null;
  discountByName: string | null;
  /** Ítems de esta parte (en partes iguales, todos los del pedido). */
  items: BillItemDto[];
  payments: PaymentDto[];
  invoiceId: string | null;
  invoiceNumber: string | null;
  paidAt: string | null;
}

export interface BillingOverviewDto {
  orderId: string;
  orderNumber: number;
  orderStatus: string;
  tableId: string;
  tableName: string;
  guestName: string | null;
  waiterName: string;
  /** Ítems cobrables (no cancelados). */
  items: (BillItemDto & { notDelivered: boolean })[];
  /** Total si se cobra en una sola cuenta, con la configuración actual. */
  totals: BillTotals;
  bills: BillDto[];
  consumidorFinalLimitCents: number;
}

export interface CreateBillsRequest {
  mode: SplitMode;
  /** IGUALES: número de partes. */
  parts?: number;
  /** ITEMS: ids de ítems de cada parte (todos los cobrables, cada uno en una sola parte). */
  groups?: string[][];
}

export interface DiscountRequest {
  /** null quita el descuento. */
  type: 'MONTO' | 'PORCENTAJE' | null;
  /** Centavos (MONTO) o puntos básicos (PORCENTAJE). */
  value?: number;
  reason?: string;
}

export interface PaymentInput {
  method: PayMethod;
  amountCents: number;
  receivedCents?: number | null;
  reference?: string | null;
}

export type CustomerInput =
  | { idType: 'CONSUMIDOR_FINAL' }
  | {
      idType: Exclude<CustomerIdType, 'CONSUMIDOR_FINAL'>;
      /** Cédula o RUC (o el teléfono, si idType es TELEFONO). */
      idNumber: string;
      name?: string | null;
      email?: string | null;
      phone?: string | null;
    };

export interface PayBillRequest {
  payments: PaymentInput[];
  customer: CustomerInput;
}

export interface PayBillResponse {
  bill: BillDto;
  invoiceId: string;
  invoiceNumber: string;
  changeCents: number;
  /** true si con este pago se cobraron todas las partes y la mesa quedó libre. */
  orderClosed: boolean;
}

export interface CustomerDto {
  id: string;
  idType: CustomerIdType;
  idNumber: string | null;
  phone: string | null;
  name: string | null;
  email: string | null;
  visits: number;
  totalSpentCents: number;
  lastVisitAt: string | null;
}

/** Datos del comprobante para imprimir (80 mm). */
export interface InvoiceDto {
  id: string;
  number: string;
  provider: string;
  issuedAt: string;
  restaurant: {
    name: string;
    legalName: string | null;
    ruc: string | null;
    address: string | null;
    phone: string | null;
  };
  customer: {
    idType: CustomerIdType;
    idNumber: string;
    name: string;
    email: string | null;
    phone: string | null;
  };
  tableName: string;
  orderNumber: number;
  partNumber: number;
  partsCount: number;
  splitMode: SplitMode;
  items: BillItemDto[];
  totals: BillTotals;
  ivaRateBp: number;
  serviceRateBp: number;
  discountReason: string | null;
  payments: PaymentDto[];
  cashierName: string;
}
