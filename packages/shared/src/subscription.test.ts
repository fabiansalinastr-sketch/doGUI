import { describe, expect, it } from 'vitest';
import {
  addMonths,
  extendPaidUntil,
  monthlyRecurringCents,
  planCharge,
  subscriptionOf,
} from './subscription';

const now = new Date('2026-12-01T15:00:00Z');

describe('subscriptionOf', () => {
  it('sin plan', () => {
    expect(subscriptionOf(null, null, now)).toEqual({
      plan: null,
      paidUntil: null,
      status: 'SIN_PLAN',
      daysLeft: null,
    });
  });

  it.each([
    ['PRUEBA', '2026-12-10T15:00:00Z', 'PRUEBA', 9],
    ['MENSUAL', '2026-12-20T15:00:00Z', 'AL_DIA', 19],
    ['MENSUAL', '2026-12-05T15:00:00Z', 'POR_VENCER', 4],
    ['ANUAL', '2026-12-06T15:00:00Z', 'POR_VENCER', 5],
    ['MENSUAL', '2026-11-30T15:00:00Z', 'VENCIDO', -1],
    ['PRUEBA', '2026-12-01T15:00:00Z', 'VENCIDO', 0],
  ])('%s hasta %s → %s', (plan, until, status, days) => {
    const s = subscriptionOf(plan, until, now);
    expect(s.status).toBe(status);
    expect(s.daysLeft).toBe(days);
  });
});

describe('planCharge', () => {
  it('suma el 15% de IVA', () => {
    expect(planCharge('MENSUAL')).toEqual({ baseCents: 2000, ivaCents: 300, totalCents: 2300 });
    expect(planCharge('ANUAL')).toEqual({ baseCents: 20000, ivaCents: 3000, totalCents: 23000 });
  });
});

describe('extendPaidUntil', () => {
  it('desde ahora si ya venció o no había plan', () => {
    expect(extendPaidUntil(null, 'MENSUAL', now)).toEqual({
      start: now,
      end: new Date('2027-01-01T15:00:00Z'),
    });
    const vencido = new Date('2026-11-20T00:00:00Z');
    expect(extendPaidUntil(vencido, 'ANUAL', now).end).toEqual(new Date('2027-12-01T15:00:00Z'));
  });

  it('desde el vencimiento si aún no pasó (no se pierden días de prueba)', () => {
    const fin = new Date('2026-12-10T15:00:00Z');
    expect(extendPaidUntil(fin, 'MENSUAL', now)).toEqual({
      start: fin,
      end: new Date('2027-01-10T15:00:00Z'),
    });
  });
});

describe('extendPaidUntil en hora de Ecuador', () => {
  it('un pago a las 21:00 del 30 de noviembre vence el 30 de diciembre', () => {
    const night = new Date('2026-12-01T02:00:00Z'); // 30 nov, 21:00 en Ecuador
    expect(extendPaidUntil(null, 'MENSUAL', night).end).toEqual(
      new Date('2026-12-31T02:00:00Z'), // 30 dic, 21:00 en Ecuador
    );
  });
});

describe('addMonths', () => {
  it('se queda en el último día de un mes corto', () => {
    expect(addMonths(new Date('2027-01-31T12:00:00Z'), 1)).toEqual(
      new Date('2027-02-28T12:00:00Z'),
    );
    expect(addMonths(new Date('2028-01-31T12:00:00Z'), 1)).toEqual(
      new Date('2028-02-29T12:00:00Z'),
    );
    expect(addMonths(new Date('2026-12-15T12:00:00Z'), 12)).toEqual(
      new Date('2027-12-15T12:00:00Z'),
    );
  });
});

describe('monthlyRecurringCents', () => {
  it('el anual cuenta un doceavo', () => {
    expect(monthlyRecurringCents('MENSUAL')).toBe(2000);
    expect(monthlyRecurringCents('ANUAL')).toBe(1667);
    expect(monthlyRecurringCents('PRUEBA')).toBe(0);
    expect(monthlyRecurringCents(null)).toBe(0);
  });
});
