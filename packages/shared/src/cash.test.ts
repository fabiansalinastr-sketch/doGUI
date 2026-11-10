import { describe, expect, it } from 'vitest';
import { BillingError, calculateBill, type BillSettings } from './billing';
import { cashChange, splitEqual, summarizeCash } from './cash';

const conIva: BillSettings = {
  ivaRateBp: 1500,
  pricesIncludeIva: true,
  serviceEnabled: true,
  serviceRateBp: 1000,
};
const sinIva: BillSettings = { ...conIva, pricesIncludeIva: false };

const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);

describe('splitEqual (dividir la cuenta en partes iguales)', () => {
  const casos = [
    { gross: 2150, discount: null },
    { gross: 1001, discount: null },
    { gross: 9999, discount: { type: 'PORCENTAJE' as const, value: 1000 } },
    { gross: 3333, discount: { type: 'MONTO' as const, value: 7 } },
    { gross: 1, discount: null },
  ];

  for (const settings of [conIva, sinIva]) {
    for (const c of casos) {
      for (let parts = 1; parts <= 7; parts++) {
        it(`${settings.pricesIncludeIva ? 'con' : 'sin'} IVA incluido · $${c.gross / 100} · ${parts} partes`, () => {
          const whole = calculateBill(
            [{ unitPriceCents: c.gross, quantity: 1 }],
            settings,
            c.discount,
          );
          const p = splitEqual(whole, parts, settings.pricesIncludeIva);
          expect(p).toHaveLength(parts);
          // Las partes suman exactamente la cuenta completa.
          for (const k of [
            'grossCents',
            'discountCents',
            'netCents',
            'baseCents',
            'ivaCents',
            'serviceCents',
            'totalCents',
          ] as const) {
            expect(sum(p, (x) => x[k])).toBe(whole[k]);
          }
          // Cada parte es coherente por sí sola.
          for (const x of p) {
            expect(x.netCents).toBe(x.grossCents - x.discountCents);
            expect(x.totalCents).toBe(x.baseCents + x.ivaCents + x.serviceCents);
            if (settings.pricesIncludeIva) expect(x.baseCents + x.ivaCents).toBe(x.netCents);
            expect(Math.min(x.baseCents, x.ivaCents, x.discountCents)).toBeGreaterThanOrEqual(0);
          }
          // Lo que paga cada persona difiere como mucho en 1 centavo.
          const totals = p.map((x) => x.totalCents);
          expect(Math.max(...totals) - Math.min(...totals)).toBeLessThanOrEqual(1);
        });
      }
    }
  }

  it('$23,37 entre 3: 7,79 + 7,79 + 7,79', () => {
    const whole = calculateBill([{ unitPriceCents: 2150, quantity: 1 }], conIva);
    expect(whole.totalCents).toBe(2337);
    expect(splitEqual(whole, 3, true).map((x) => x.totalCents)).toEqual([779, 779, 779]);
  });

  it('rechaza un número de partes inválido', () => {
    const whole = calculateBill([{ unitPriceCents: 100, quantity: 1 }], conIva);
    expect(() => splitEqual(whole, 0, true)).toThrow(BillingError);
    expect(() => splitEqual(whole, 2.5, true)).toThrow(BillingError);
  });
});

describe('vuelto', () => {
  it('calcula el vuelto y rechaza efectivo insuficiente', () => {
    expect(cashChange(2337, 5000)).toBe(2663);
    expect(cashChange(2337, 2337)).toBe(0);
    expect(() => cashChange(2337, 2000)).toThrow(BillingError);
  });
});

describe('cierre de caja', () => {
  it('suma por método; el efectivo esperado es el inicial más los cobros en efectivo', () => {
    const s = summarizeCash(5000, [
      { method: 'EFECTIVO', amountCents: 2337 },
      { method: 'TARJETA', amountCents: 1500 },
      { method: 'EFECTIVO', amountCents: 663 },
      { method: 'TRANSFERENCIA', amountCents: 1000 },
    ]);
    expect(s).toEqual({
      totalsByMethod: { EFECTIVO: 3000, TARJETA: 1500, TRANSFERENCIA: 1000 },
      expectedCashCents: 8000,
      totalCents: 5500,
      refundsCents: 0,
    });
  });

  it('las devoluciones por nota de crédito se restan de su método y del efectivo esperado', () => {
    const s = summarizeCash(
      5000,
      [
        { method: 'EFECTIVO', amountCents: 3000 },
        { method: 'TARJETA', amountCents: 1500 },
      ],
      [{ refundMethod: 'EFECTIVO', amountCents: 1200 }],
    );
    expect(s).toEqual({
      totalsByMethod: { EFECTIVO: 1800, TARJETA: 1500, TRANSFERENCIA: 0 },
      expectedCashCents: 6800,
      totalCents: 3300,
      refundsCents: 1200,
    });
  });

  it('sin cobros, se espera el monto inicial', () => {
    expect(summarizeCash(5000, []).expectedCashCents).toBe(5000);
  });
});

describe('partes iguales con tarifas mixtas', () => {
  it('cada parte cuadra y la suma de las partes es la cuenta completa', () => {
    const t = calculateBill(
      [
        { unitPriceCents: 1150, quantity: 3, ivaRateBp: 1500 },
        { unitPriceCents: 133, quantity: 2, ivaRateBp: 0 },
      ],
      { ivaRateBp: 1500, pricesIncludeIva: true, serviceEnabled: true, serviceRateBp: 1000 },
    );
    const parts = splitEqual(t, 3, true);
    for (const p of parts) {
      expect(p.baseCents + p.ivaCents + p.serviceCents).toBe(p.totalCents);
      expect(p.byRate.reduce((a, r) => a + r.baseCents, 0)).toBe(p.baseCents);
      expect(p.byRate.reduce((a, r) => a + r.ivaCents, 0)).toBe(p.ivaCents);
    }
    const sum = (k: 'totalCents' | 'ivaCents' | 'baseCents') => parts.reduce((a, p) => a + p[k], 0);
    expect(sum('totalCents')).toBe(t.totalCents);
    expect(sum('ivaCents')).toBe(t.ivaCents);
    expect(sum('baseCents')).toBe(t.baseCents);
  });
});
