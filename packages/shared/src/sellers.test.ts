import { describe, expect, it } from 'vitest';
import {
  commissionFor,
  normalizeSellerCode,
  SELLER_CODE_ALPHABET,
  sellerCodePrefix,
} from './sellers';

describe('código del vendedor', () => {
  it.each([
    ['Ana Pérez', 'ANA'],
    ['Ángela Ortiz', 'ANG'],
    ['Ñuño', 'NUN'],
    ['Óscar Lima', 'SCA'], // sin O, I ni L (se confunden al dictarlos)
    ['123', 'DG'],
  ])('prefijo de «%s» → %s', (name, prefix) => {
    expect(sellerCodePrefix(name)).toBe(prefix);
  });

  it('el alfabeto no tiene letras confusas', () => {
    for (const c of '01OIL') expect(SELLER_CODE_ALPHABET).not.toContain(c);
  });

  it('normaliza lo que se escribe', () => {
    expect(normalizeSellerCode(' ana-7k2 ')).toBe('ANA7K2');
  });
});

describe('commissionFor', () => {
  it.each([
    ['MENSUAL', 0, 'VENTA', 1000],
    ['ANUAL', 0, 'VENTA', 3000],
    ['MENSUAL', 1, 'RENOVACION', 200],
    ['MENSUAL', 11, 'RENOVACION', 200],
    ['MENSUAL', 12, null, 0],
    ['ANUAL', 12, null, 0],
    ['ANUAL', 3, 'RENOVACION', 1800], // meses 4 a 12 = 9 × $2
  ] as const)('%s con %d meses pagados antes → %s %d', (plan, before, kind, cents) => {
    expect(commissionFor(plan, before)).toEqual({ kind, cents });
  });

  it('un cliente mensual de un año deja $32 al vendedor', () => {
    let total = 0;
    for (let m = 0; m < 12; m++) total += commissionFor('MENSUAL', m).cents;
    expect(total).toBe(3200);
  });
});
