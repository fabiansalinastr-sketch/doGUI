import { describe, expect, it } from 'vitest';
import { formatCents, parseToCents } from './money';
import { localDateKey, localHour } from './time';

describe('parseToCents', () => {
  it.each([
    ['12,50', 1250],
    ['12.5', 1250],
    ['12', 1200],
    ['$ 1.234,56', 123456],
    ['1,234.56', 123456],
    ['0,05', 5],
    ['-3,10', -310],
  ])('"%s" → %d', (input, expected) => {
    expect(parseToCents(input)).toBe(expected);
  });

  it.each(['', 'abc', '12,345', '1,2,3x'])('rechaza "%s"', (input) => {
    expect(parseToCents(input)).toBeNull();
  });
});

describe('formatCents', () => {
  it('formatea en USD', () => {
    const text = formatCents(123456);
    expect(text).toContain('1.234,56');
    expect(text).toContain('$');
  });

  it('rechaza montos no enteros', () => {
    expect(() => formatCents(12.5)).toThrow();
  });
});

describe('zona horaria America/Guayaquil (UTC-5)', () => {
  it('a las 02:00 UTC todavía es el día anterior en Ecuador', () => {
    const d = new Date('2026-03-10T02:00:00Z');
    expect(localDateKey(d)).toBe('2026-03-09');
    expect(localHour(d)).toBe(21);
  });
});
