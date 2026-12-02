import { describe, expect, it } from 'vitest';
import { plural } from './text';

describe('plural', () => {
  it('usa el singular solo con 1', () => {
    expect(plural(1, 'plato', 'platos')).toBe('1 plato');
    expect(plural(0, 'plato', 'platos')).toBe('0 platos');
    expect(plural(3, 'nota de crédito', 'notas de crédito')).toBe('3 notas de crédito');
    expect(plural(1200, 'venta', 'ventas')).toBe('1.200 ventas');
  });
});
