import { describe, expect, it } from 'vitest';
import { shouldLock } from './autoLockRule';

describe('cierre por inactividad', () => {
  const t0 = 1_000_000;
  it('se cierra al cumplirse los minutos sin uso', () => {
    expect(shouldLock(t0, t0 + 9 * 60_000, 10)).toBe(false);
    expect(shouldLock(t0, t0 + 10 * 60_000, 10)).toBe(true);
  });
  it('0 minutos = nunca', () => {
    expect(shouldLock(t0, t0 + 24 * 3_600_000, 0)).toBe(false);
  });
});
