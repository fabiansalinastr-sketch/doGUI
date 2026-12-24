import { momentoDeLectura } from './momento';

const ahora = new Date('2026-01-01T12:00:00.000Z');

describe('momentoDeLectura', () => {
  it('usa la hora de llegada si la lectura es del momento', () => {
    expect(momentoDeLectura(undefined, ahora)).toEqual(ahora);
  });

  it('resta la antigüedad de una lectura que estuvo guardada sin internet', () => {
    expect(momentoDeLectura(3600, ahora).toISOString()).toBe('2026-01-01T11:00:00.000Z');
  });
});
