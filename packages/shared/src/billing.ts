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
 * 7. IVA por plato: cada línea puede tener su tarifa (15 %, 0 %…; sin tarifa = la general). Se
 *    calcula por tarifa y el descuento se reparte entre tarifas en proporción a su bruto
 *    (los centavos sobrantes van a las de mayor bruto). Con una sola tarifa es idéntico a antes.
 */

export interface BillLine {
  unitPriceCents: number;
  quantity: number;
  /** Tarifa de IVA de esta línea en puntos básicos; null/ausente = la general de la cuenta. */
  ivaRateBp?: number | null;
}

/** Totales de una tarifa de IVA (para el comprobante: "Subtotal 15 %", "Subtotal 0 %"…). */
export interface RateTotals {
  ivaRateBp: number;
  grossCents: number;
  baseCents: number;
  ivaCents: number;
}

/**
 * Servicio que corresponde a un pedido: el del restaurante, salvo que sea para llevar o a
 * domicilio y el dueño haya decidido no cobrarlo ahí.
 */
export function effectiveServiceRateBp(
  r: { serviceEnabled: boolean; serviceRateBp: number; serviceOnTakeaway: boolean },
  takeaway: boolean,
): number {
  if (!r.serviceEnabled) return 0;
  return takeaway && !r.serviceOnTakeaway ? 0 : r.serviceRateBp;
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
  /** Desglose por tarifa de IVA, de la mayor a la menor. */
  byRate: RateTotals[];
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

/** Reparte `total` en partes proporcionales a `weights` (suma exacta, residuo a los mayores). */
export function allocate(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) return weights.map((_, i) => (i === 0 ? total : 0));
  const raw = weights.map((w) => Math.floor((total * w) / sum));
  let left = total - raw.reduce((a, b) => a + b, 0);
  const order = weights.map((w, i) => i).sort((a, b) => weights[b]! - weights[a]! || a - b);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) raw[order[k]!]! += 1;
  return raw;
}

export function calculateBill(
  lines: readonly BillLine[],
  settings: BillSettings,
  discount?: DiscountInput | null,
): BillTotals {
  assertInt(settings.ivaRateBp, 'El IVA');
  assertInt(settings.serviceRateBp, 'El servicio');

  // Bruto por tarifa de IVA.
  const grossByRate = new Map<number, number>();
  let grossCents = 0;
  for (const line of lines) {
    assertInt(line.unitPriceCents, 'El precio');
    assertInt(line.quantity, 'La cantidad');
    const rate = line.ivaRateBp ?? settings.ivaRateBp;
    assertInt(rate, 'El IVA del plato');
    const g = line.unitPriceCents * line.quantity;
    grossCents += g;
    grossByRate.set(rate, (grossByRate.get(rate) ?? 0) + g);
  }
  if (grossByRate.size === 0) grossByRate.set(settings.ivaRateBp, 0);

  const discountCents = calculateDiscount(grossCents, discount);
  const netCents = grossCents - discountCents;

  const rates = [...grossByRate.keys()].sort((a, b) => b - a);
  const discounts = allocate(
    discountCents,
    rates.map((r) => grossByRate.get(r)!),
  );
  const byRate: RateTotals[] = rates.map((rate, i) => {
    const gross = grossByRate.get(rate)!;
    const net = gross - discounts[i]!;
    let base: number;
    let iva: number;
    if (settings.pricesIncludeIva) {
      base = roundDiv(net * 10_000, 10_000 + rate);
      iva = net - base;
    } else {
      base = net;
      iva = roundDiv(base * rate, 10_000);
    }
    return { ivaRateBp: rate, grossCents: gross, baseCents: base, ivaCents: iva };
  });
  const baseCents = byRate.reduce((a, r) => a + r.baseCents, 0);
  const ivaCents = byRate.reduce((a, r) => a + r.ivaCents, 0);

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
    byRate,
  };
}
