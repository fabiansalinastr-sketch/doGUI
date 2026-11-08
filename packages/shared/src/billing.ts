import { type DiscountType } from './enums';

/**
 * Cálculo de totales de una cuenta. Lógica pura y compartida: la API la usa para cobrar y la
 * web para mostrar la misma cifra antes de enviar.
 *
 * Reglas (ver docs/decisiones.md):
 * 1. Subtotal bruto = Σ precio unitario × cantidad (los ítems cancelados no se pasan aquí).
 * 2. El descuento se aplica sobre el subtotal bruto, antes de impuestos.
 * 3. Base imponible: si los precios incluyen IVA, base = neto ÷ (1 + IVA); si no, base = neto.
 * 4. IVA sobre la base (solo ítems). Si los precios incluyen IVA, IVA = neto − base, para que
 *    base + IVA sea exactamente lo que dice el menú.
 * 5. Servicio (si está activo) sobre la base sin IVA; el servicio no lleva IVA.
 * 6. Total = base + IVA + servicio. Redondeo half-up a centavos en cada componente.
 */

export interface BillLine {
  unitPriceCents: number;
  quantity: number;
}

export interface BillSettings {
  /** Puntos básicos: 1500 = 15 %. */
  ivaRateBp: number;
  pricesIncludeIva: boolean;
  serviceEnabled: boolean;
  serviceRateBp: number;
}

export type DiscountInput =
  | { type: Extract<DiscountType, 'MONTO'>; value: number /* centavos */ }
  | { type: Extract<DiscountType, 'PORCENTAJE'>; value: number /* puntos básicos */ };

export interface BillTotals {
  grossCents: number;
  discountCents: number;
  /** Subtotal bruto menos descuento (lo que suman los precios del menú tras el descuento). */
  netCents: number;
  baseCents: number;
  ivaCents: number;
  serviceCents: number;
  totalCents: number;
}

export class BillingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BillingError';
  }
}

/** División entera con redondeo half-up para numerador y divisor no negativos. */
export function roundDiv(numerator: number, divisor: number): number {
  if (divisor <= 0) throw new BillingError('Divisor inválido');
  if (numerator < 0) return -roundDiv(-numerator, divisor);
  return Math.floor((2 * numerator + divisor) / (2 * divisor));
}

function assertInt(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new BillingError(`${label} debe ser un entero no negativo`);
  }
}

export function calculateDiscount(grossCents: number, discount?: DiscountInput | null): number {
  if (!discount) return 0;
  assertInt(discount.value, 'El descuento');
  if (discount.type === 'PORCENTAJE') {
    if (discount.value > 10_000) throw new BillingError('El descuento no puede superar el 100 %');
    return roundDiv(grossCents * discount.value, 10_000);
  }
  if (discount.value > grossCents) {
    throw new BillingError('El descuento no puede superar el subtotal');
  }
  return discount.value;
}

export function calculateBill(
  lines: readonly BillLine[],
  settings: BillSettings,
  discount?: DiscountInput | null,
): BillTotals {
  assertInt(settings.ivaRateBp, 'El IVA');
  assertInt(settings.serviceRateBp, 'El servicio');

  let grossCents = 0;
  for (const line of lines) {
    assertInt(line.unitPriceCents, 'El precio');
    assertInt(line.quantity, 'La cantidad');
    grossCents += line.unitPriceCents * line.quantity;
  }

  const discountCents = calculateDiscount(grossCents, discount);
  const netCents = grossCents - discountCents;

  let baseCents: number;
  let ivaCents: number;
  if (settings.pricesIncludeIva) {
    baseCents = roundDiv(netCents * 10_000, 10_000 + settings.ivaRateBp);
    ivaCents = netCents - baseCents;
  } else {
    baseCents = netCents;
    ivaCents = roundDiv(baseCents * settings.ivaRateBp, 10_000);
  }

  const serviceCents = settings.serviceEnabled
    ? roundDiv(baseCents * settings.serviceRateBp, 10_000)
    : 0;

  return {
    grossCents,
    discountCents,
    netCents,
    baseCents,
    ivaCents,
    serviceCents,
    totalCents: baseCents + ivaCents + serviceCents,
  };
}
