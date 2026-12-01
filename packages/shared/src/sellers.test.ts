import { describe, expect, it } from 'vitest';
import { normalizeSellerCode, SELLER_CODE_ALPHABET, sellerCodePrefix } from './sellers';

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
