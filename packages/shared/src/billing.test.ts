import { describe, expect, it } from 'vitest';
import { BillingError, calculateBill, roundDiv, type BillSettings } from './billing';

const conIva: BillSettings = {
  ivaRateBp: 1500,
  pricesIncludeIva: true,
  serviceEnabled: true,
  serviceRateBp: 1000,
};
const sinIva: BillSettings = { ...conIva, pricesIncludeIva: false };

// 2 × encebollado ($5,50) + 1 × bandera ($10,50) = $21,50
const lineas = [
  { unitPriceCents: 550, quantity: 2 },
  { unitPriceCents: 1050, quantity: 1 },
];

describe('roundDiv (half-up)', () => {
  it.each([
    [5, 10, 1],
    [4, 10, 0],
    [15, 10, 2],
    [25, 10, 3],
    [-5, 10, -1],
    [0, 7, 0],
  ])('%d / %d → %d', (n, d, r) => {
    expect(roundDiv(n, d)).toBe(r);
  });
});

describe('calculateBill', () => {
  it('precios con IVA incluido: base + IVA = precio del menú; servicio sobre la base', () => {
    const t = calculateBill(lineas, conIva);
    expect(t).toEqual({
      grossCents: 2150,
      discountCents: 0,
      netCents: 2150,
      baseCents: 1870, // 2150 / 1,15 = 1869,56 → 1870
      ivaCents: 280,
      serviceCents: 187,
      totalCents: 2337,
      byRate: [{ ivaRateBp: 1500, grossCents: 2150, baseCents: 1870, ivaCents: 280 }],
    });
    expect(t.baseCents + t.ivaCents).toBe(t.netCents);
  });

  it('precios sin IVA: IVA y servicio se suman a la base', () => {
    const t = calculateBill([{ unitPriceCents: 1000, quantity: 1 }], sinIva);
    expect(t).toMatchObject({
      baseCents: 1000,
      ivaCents: 150,
      serviceCents: 100,
      totalCents: 1250,
    });
  });

  it('sin cargo por servicio', () => {
    const t = calculateBill(lineas, { ...conIva, serviceEnabled: false });
    expect(t.serviceCents).toBe(0);
    expect(t.totalCents).toBe(2150);
  });

  it('descuento porcentual antes de impuestos', () => {
    const t = calculateBill(lineas, conIva, { type: 'PORCENTAJE', value: 1000 });
    expect(t).toMatchObject({
      discountCents: 215,
      netCents: 1935,
      baseCents: 1683,
      ivaCents: 252,
      serviceCents: 168,
      totalCents: 2103,
    });
  });

  it('descuento por monto', () => {
    const t = calculateBill(lineas, sinIva, { type: 'MONTO', value: 150 });
    expect(t).toMatchObject({ netCents: 2000, ivaCents: 300, serviceCents: 200, totalCents: 2500 });
  });

  it('descuento del 100 % deja todo en cero', () => {
    const t = calculateBill(lineas, conIva, { type: 'PORCENTAJE', value: 10_000 });
    expect(t.totalCents).toBe(0);
  });

  it('cuenta vacía', () => {
    expect(calculateBill([], conIva).totalCents).toBe(0);
  });

  it('rechaza descuentos mayores al subtotal o al 100 %', () => {
    expect(() => calculateBill(lineas, conIva, { type: 'MONTO', value: 2151 })).toThrow(
      BillingError,
    );
    expect(() => calculateBill(lineas, conIva, { type: 'PORCENTAJE', value: 10_001 })).toThrow(
      BillingError,
    );
  });

  it('rechaza montos no enteros', () => {
    expect(() => calculateBill([{ unitPriceCents: 5.5, quantity: 1 }], conIva)).toThrow(
      BillingError,
    );
  });

  it('el total nunca se desvía por acumulación: 100 cuentas de $0,99', () => {
    for (let q = 1; q <= 100; q++) {
      const t = calculateBill([{ unitPriceCents: 99, quantity: q }], conIva);
      expect(t.baseCents + t.ivaCents).toBe(99 * q);
      expect(t.totalCents).toBe(t.baseCents + t.ivaCents + t.serviceCents);
    }
  });
});

describe('IVA por plato (tarifas mixtas)', () => {
  // Agua con IVA 0 % y comida con 15 %, precios con IVA incluido.
  const mixtas = [
    { unitPriceCents: 1150, quantity: 2, ivaRateBp: 1500 },
    { unitPriceCents: 100, quantity: 3, ivaRateBp: 0 },
  ];

  it('calcula base e IVA por tarifa y el servicio sobre la base total', () => {
    const t = calculateBill(mixtas, conIva);
    expect(t.byRate).toEqual([
      { ivaRateBp: 1500, grossCents: 2300, baseCents: 2000, ivaCents: 300 },
      { ivaRateBp: 0, grossCents: 300, baseCents: 300, ivaCents: 0 },
    ]);
    expect(t).toMatchObject({
      baseCents: 2300,
      ivaCents: 300,
      serviceCents: 230,
      totalCents: 2830,
    });
  });

  it('reparte el descuento entre tarifas en proporción al bruto, sin perder centavos', () => {
    const t = calculateBill(mixtas, conIva, { type: 'MONTO', value: 260 });
    expect(t.byRate.map((r) => r.grossCents)).toEqual([2300, 300]);
    // 260 × 2300/2600 = 230 y 260 × 300/2600 = 30.
    expect(t.byRate[0]!.baseCents + t.byRate[0]!.ivaCents).toBe(2300 - 230);
    expect(t.byRate[1]!.baseCents).toBe(300 - 30);
    expect(t.discountCents).toBe(260);
    expect(t.baseCents + t.ivaCents).toBe(t.netCents);
  });

  it('sin tarifa en la línea usa la general (igual que antes)', () => {
    const a = calculateBill([{ unitPriceCents: 999, quantity: 1 }], conIva);
    const b = calculateBill([{ unitPriceCents: 999, quantity: 1, ivaRateBp: null }], conIva);
    expect(b).toEqual(a);
  });
});
