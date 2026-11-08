import { describe, expect, it } from 'vitest';
import { formatAxisMoney, niceTicks } from './chartScale';

describe('niceTicks', () => {
  it('da valores redondos que cubren el máximo', () => {
    expect(niceTicks(148_695)).toEqual([0, 50_000, 100_000, 150_000]);
    expect(niceTicks(1000)).toEqual([0, 250, 500, 750, 1000]);
    expect(niceTicks(7)).toEqual([0, 2, 4, 6, 8]);
  });
  it('sin datos dibuja una escala mínima', () => {
    expect(niceTicks(0)).toEqual([0, 1]);
  });
});

describe('formatAxisMoney', () => {
  it('dólares enteros y "mil" desde 10 000', () => {
    expect(formatAxisMoney(150_000)).toBe('$1.500');
    expect(formatAxisMoney(0)).toBe('$0');
    expect(formatAxisMoney(1_250_000)).toBe('$12,5 mil');
  });
});
