import { CURRENCY, LOCALE } from './constants';

/**
 * Todos los montos de Dogui son enteros en centavos de USD.
 * Estas utilidades son la única puerta de entrada/salida entre centavos y texto.
 */

const formatter = new Intl.NumberFormat(LOCALE, {
  style: 'currency',
  currency: CURRENCY,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function assertCents(value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Monto inválido: se esperaba un entero en centavos y llegó ${value}`);
  }
}

/** 1250 → "$12,50" (formato es-EC). */
export function formatCents(cents: number): string {
  assertCents(cents);
  return formatter.format(cents / 100);
}

/** Tarifa en puntos básicos → "15 %", "12,5 %", "0 %". */
export function formatRate(bp: number): string {
  return `${String(bp / 100).replace('.', ',')} %`;
}

/**
 * Convierte texto ingresado por el usuario ("12,50", "12.5", "$ 1.234,56") a centavos.
 * Devuelve `null` si el texto no es un monto válido. No usa aritmética de punto flotante.
 */
export function parseToCents(input: string): number | null {
  let s = input.replace(/[$\s]/g, '');
  if (s === '') return null;
  const negative = s.startsWith('-');
  if (negative) s = s.slice(1);

  // Si hay coma y punto, el último que aparezca es el separador decimal.
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  const decimalSep = lastComma > lastDot ? ',' : lastDot > lastComma ? '.' : null;

  let intPart = s;
  let fracPart = '';
  if (decimalSep) {
    const idx = s.lastIndexOf(decimalSep);
    intPart = s.slice(0, idx);
    fracPart = s.slice(idx + 1);
  }
  intPart = intPart.replace(/[.,]/g, '');
  if (intPart === '') intPart = '0';
  if (!/^\d+$/.test(intPart) || !/^\d{0,2}$/.test(fracPart)) return null;

  const cents = Number(intPart) * 100 + Number(fracPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) return null;
  return negative ? -cents : cents;
}
