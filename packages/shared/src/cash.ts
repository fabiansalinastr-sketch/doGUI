import { type BillTotals, BillingError } from './billing';
import { type CustomerIdType, type PayMethod, type SplitMode } from './enums';
import { type ElectronicInfoDto } from './sri';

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
  const service = share(t.serviceCents);
  const discount = share(t.discountCents);
  // IVA, base y bruto de cada tarifa, repartidos igual entre las partes.
  const byRate = t.byRate.length
    ? t.byRate
    : [{ ivaRateBp: 0, grossCents: t.grossCents, baseCents: t.baseCents, ivaCents: t.ivaCents }];
  const ivaShares = byRate.map((r) => share(r.ivaCents));
  const baseShares = byRate.map((r) => share(r.baseCents));
  const grossShares = byRate.map((r) => share(r.grossCents));

  return total.map((tot, i) => {
    const iva = ivaShares.reduce((a, s) => a + s[i]!, 0);
    const base = tot - iva - service[i]!;
    // Con IVA incluido, el neto (lo que suman los precios del menú) es base + IVA.
    const net = pricesIncludeIva ? base + iva : base;
    const gross = net + discount[i]!;
    // Ajuste de centavos: la tarifa mayor absorbe la diferencia para que todo cuadre por parte.
    const partRates = byRate.map((r, k) => ({
      ivaRateBp: r.ivaRateBp,
      grossCents: grossShares[k]![i]!,
      baseCents: baseShares[k]![i]!,
      ivaCents: ivaShares[k]![i]!,
    }));
    partRates[0]!.baseCents += base - partRates.reduce((a, r) => a + r.baseCents, 0);
    partRates[0]!.grossCents += gross - partRates.reduce((a, r) => a + r.grossCents, 0);
    return {
      grossCents: gross,
      discountCents: discount[i]!,
      netCents: net,
      baseCents: base,
      ivaCents: iva,
      serviceCents: service[i]!,
      totalCents: tot,
      byRate: partRates,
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
  /** Devoluciones por notas de crédito hechas desde esta caja. */
  refunds: readonly { refundMethod: PayMethod; amountCents: number }[] = [],
): {
  totalsByMethod: TotalsByMethod;
  expectedCashCents: number;
  totalCents: number;
  refundsCents: number;
} {
  const totalsByMethod: TotalsByMethod = { EFECTIVO: 0, TARJETA: 0, TRANSFERENCIA: 0 };
  for (const p of payments) totalsByMethod[p.method] += p.amountCents;
  // Los totales son netos: lo devuelto sale del método con el que se devolvió.
  let refundsCents = 0;
  for (const r of refunds) {
    totalsByMethod[r.refundMethod] -= r.amountCents;
    refundsCents += r.amountCents;
  }
  return {
    refundsCents,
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
  /** Devuelto por notas de crédito desde esta caja (ya restado de los totales). */
  refundsCents: number;
  creditNotesCount: number;
  /** Cuentas generadas en esta caja que aún no se cobran (impiden cerrar). */
  billsOpen: number;
  /**
   * Caja abierta: lo que cobraron los repartidores y aún no se registra en caja (pedidos
   * entregados «al recibir»). El efectivo lo tienen ellos hasta que lo entreguen.
   */
  driversPending: { driverName: string; orders: number; totalCents: number }[];
  notes: string | null;
}

export interface BillItemDto {
  id: string;
  dishName: string;
  /** Opciones elegidas en texto (guarnición, extras…). */
  options: string | null;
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
  /** Transferencia: titular y foto del comprobante (id de la foto privada). */
  payerName: string | null;
  proofMediaId: string | null;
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
  /** Servicio que aplica a este pedido (0 si es para llevar y no se cobra ahí). */
  serviceRateBp: number;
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
  /** Transferencia: titular de la cuenta y foto del comprobante (subida antes con /media/comprobantes). */
  payerName?: string | null;
  proofMediaId?: string | null;
}

export type CustomerInput =
  | { idType: 'CONSUMIDOR_FINAL'; /** «A nombre de» (opcional). */ name?: string | null }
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
    mainAddress: string | null;
    keepsAccounting: boolean;
    specialTaxpayer: string | null;
    /** Leyenda del régimen (RIMPE) o vacía. */
    regimeLegend: string;
  };
  /** Si se anuló con nota de crédito. */
  creditNote: CreditNoteDto | null;
  customer: {
    /** «A nombre de» (consumidor final con nombre). */
    aNombreDe: string | null;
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
  /** Factura electrónica (SRI), si el negocio la tiene activa. */
  electronic: ElectronicInfoDto | null;
}

// ─────────────────────────── Notas de crédito ───────────────────────────

export interface CreditNoteDto {
  id: string;
  number: string;
  invoiceId: string;
  invoiceNumber: string;
  reason: string;
  refundMethod: PayMethod;
  amountCents: number;
  createdAt: string;
  createdByName: string;
}

export interface CreateCreditNoteRequest {
  reason: string;
  /** Cómo se devuelve el dinero al cliente. */
  refundMethod: PayMethod;
}

/** Fila de la lista de comprobantes emitidos. */
export interface InvoiceListItemDto {
  id: string;
  number: string;
  issuedAt: string;
  tableName: string;
  orderNumber: number;
  customerName: string;
  totalCents: number;
  creditNoteNumber: string | null;
}
