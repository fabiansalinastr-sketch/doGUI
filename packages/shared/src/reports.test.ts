import { describe, expect, it } from 'vitest';
import {
  addDaysKey,
  averageCents,
  byWeekday,
  daysInRange,
  fillDaily,
  fillHours,
  isDateKey,
  isoWeekday,
  maskIdentifier,
  presetRange,
  validateRange,
} from './reports';

describe('fechas de reportes', () => {
  it('valida fechas reales', () => {
    expect(isDateKey('2026-11-08')).toBe(true);
    expect(isDateKey('2026-02-30')).toBe(false);
    expect(isDateKey('2026-2-3')).toBe(false);
  });

  it('suma días cruzando meses y años', () => {
    expect(addDaysKey('2026-11-08', -7)).toBe('2026-11-01');
    expect(addDaysKey('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysKey('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('presets terminan hoy e incluyen hoy', () => {
    expect(presetRange('hoy', '2026-11-08')).toEqual({ from: '2026-11-08', to: '2026-11-08' });
    const r = presetRange('30d', '2026-11-08');
    expect(r).toEqual({ from: '2026-10-10', to: '2026-11-08' });
    expect(daysInRange(r)).toBe(30);
  });

  it('rechaza periodos inválidos', () => {
    const today = '2026-11-08';
    expect(validateRange({ from: '2026-11-01', to: '2026-11-08' }, today)).toBeNull();
    expect(validateRange({ from: '2026-11-09', to: '2026-11-10' }, today)).toMatch(/futuro/);
    expect(validateRange({ from: '2026-11-08', to: '2026-11-01' }, today)).toMatch(/posterior/);
    expect(validateRange({ from: '2024-01-01', to: '2026-11-08' }, today)).toMatch(/366/);
    expect(validateRange({ from: 'ayer', to: '2026-11-08' }, today)).toMatch(/formato/);
  });

  it('día de la semana ISO', () => {
    expect(isoWeekday('2026-11-08')).toBe(7); // domingo
    expect(isoWeekday('2026-11-09')).toBe(1); // lunes
  });
});

describe('series', () => {
  const range = { from: '2026-11-02', to: '2026-11-08' };

  it('completa los días sin ventas', () => {
    const out = fillDaily(range, [{ date: '2026-11-04', salesCents: 500, orders: 2 }]);
    expect(out).toHaveLength(7);
    expect(out[2]).toEqual({ date: '2026-11-04', salesCents: 500, orders: 2 });
    expect(out[0]).toEqual({ date: '2026-11-02', salesCents: 0, orders: 0 });
  });

  it('promedia cada día de la semana por las veces que aparece', () => {
    // 14 días: dos lunes. Solo uno vendió 1000 → promedio 500.
    const r = { from: '2026-11-02', to: '2026-11-15' };
    const rows = byWeekday(r, [{ date: '2026-11-02', salesCents: 1000, orders: 3 }]);
    expect(rows).toHaveLength(7);
    expect(rows[0]).toEqual({
      weekday: 1,
      salesCents: 1000,
      orders: 3,
      occurrences: 2,
      avgSalesCents: 500,
    });
    expect(rows.reduce((s, x) => s + x.occurrences, 0)).toBe(14);
  });

  it('en 30 días no favorece al día que aparece 5 veces', () => {
    const r = { from: '2026-10-10', to: '2026-11-08' };
    const daily = fillDaily(r, []).map((d) => ({ ...d, salesCents: 1000 }));
    const rows = byWeekday(r, daily);
    expect(new Set(rows.map((x) => x.avgSalesCents))).toEqual(new Set([1000]));
    expect(Math.max(...rows.map((x) => x.occurrences))).toBe(5);
  });

  it('rellena huecos de horas pero no los extremos', () => {
    expect(fillHours([])).toEqual([]);
    const out = fillHours([
      { hour: 12, salesCents: 100, orders: 1 },
      { hour: 14, salesCents: 300, orders: 2 },
    ]);
    expect(out.map((x) => x.hour)).toEqual([12, 13, 14]);
    expect(out[1]).toEqual({ hour: 13, salesCents: 0, orders: 0 });
  });

  it('promedio sin pedidos es 0', () => {
    expect(averageCents(1000, 0)).toBe(0);
    expect(averageCents(1001, 2)).toBe(501);
  });
});

describe('maskIdentifier', () => {
  it('oculta el centro de cédulas, RUC y teléfonos', () => {
    expect(maskIdentifier('1710034065')).toBe('171•••4065');
    expect(maskIdentifier('1790012345001')).toBe('179••••••5001');
    expect(maskIdentifier('12345')).toBe('12345');
  });
});
