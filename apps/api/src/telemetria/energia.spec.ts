import { consumoPorDia } from './energia';

const fila = (iso: string, energyKwh: number | null) => ({ createdAt: new Date(iso), energyKwh });

describe('consumoPorDia', () => {
  it('suma las diferencias del contador y las reparte por día de Ecuador', () => {
    const r = consumoPorDia([
      fila('2027-01-01T04:00:00Z', 10), // 31-dic 23:00
      fila('2027-01-01T04:59:00Z', 11),
      fila('2027-01-01T06:00:00Z', 13.5),
    ]);
    expect(r.porDia).toEqual([
      { dia: '2026-12-31', kwh: 1 },
      { dia: '2027-01-01', kwh: 2.5 },
    ]);
    expect(r.totalKwh).toBe(3.5);
  });

  it('no resta cuando el contador se reinicia e ignora lecturas sin dato', () => {
    const r = consumoPorDia([
      fila('2027-01-01T12:00:00Z', 50),
      fila('2027-01-01T12:01:00Z', null),
      fila('2027-01-01T12:02:00Z', 0),
      fila('2027-01-01T12:03:00Z', 0.25),
    ]);
    expect(r.totalKwh).toBe(0.25);
  });

  it('sin contador no hay consumo', () => {
    expect(consumoPorDia([fila('2027-01-01T12:00:00Z', null)])).toEqual({
      totalKwh: null,
      porDia: [],
    });
  });
});
