import { describe, expect, it } from 'vitest';
import {
  cleanAxis,
  ean13CheckDigit,
  internalBarcode,
  isValidEan13,
  variantCombos,
  variantLabel,
  weightedCost,
} from './inventory';

describe('códigos de barras', () => {
  it('calcula el verificador EAN-13 (ejemplo conocido)', () => {
    expect(ean13CheckDigit('400638133393')).toBe(1);
    expect(isValidEan13('4006381333931')).toBe(true);
    expect(isValidEan13('4006381333932')).toBe(false);
  });

  it('el código interno empieza en 20, tiene 13 dígitos y es EAN-13 válido', () => {
    const c = internalBarcode(1);
    expect(c).toBe('2000000000015');
    expect(isValidEan13(c)).toBe(true);
    expect(isValidEan13(internalBarcode(987_654))).toBe(true);
    expect(() => internalBarcode(0)).toThrow();
  });
});

describe('variantes', () => {
  it('limpia tallas y colores: sin vacíos ni repetidos', () => {
    expect(cleanAxis([' M ', 'm', '', 'Azul  marino', 'L'])).toEqual(['M', 'Azul marino', 'L']);
  });

  it('arma la tabla talla × color, o una sola si no hay ejes', () => {
    expect(variantCombos(['S', 'M'], ['Negro'])).toEqual([
      { size: 'S', color: 'Negro' },
      { size: 'M', color: 'Negro' },
    ]);
    expect(variantCombos([], [])).toEqual([{ size: '', color: '' }]);
    expect(variantLabel({ size: '', color: '' })).toBe('Única');
    expect(variantLabel({ size: 'M', color: 'Negro' })).toBe('M · Negro');
  });
});

describe('costo promedio', () => {
  it('pondera el costo anterior con la entrada nueva', () => {
    // 10 a $5 + 10 a $7 = 20 a $6.
    expect(weightedCost(10, 500, 10, 700)).toBe(600);
    // Sin stock, el costo es el de la entrada.
    expect(weightedCost(0, 0, 5, 800)).toBe(800);
    // Stock negativo (vendido de más) no distorsiona el promedio.
    expect(weightedCost(-2, 500, 4, 900)).toBe(900);
  });
});
