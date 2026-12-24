import { tramosTapa } from './tramos-tapa';

const t = (min: number) => new Date(Date.UTC(2026, 0, 1, 0, min));
const fila = (min: number, lidOpen: boolean | null) => ({ createdAt: t(min), lidOpen });
const tramo = (a: number, b: number, abierta: boolean) => ({
  desde: t(a).toISOString(),
  hasta: t(b).toISOString(),
  abierta,
});

describe('tramosTapa', () => {
  it('une lecturas seguidas con el mismo estado y corta al cambiar', () => {
    const filas = [fila(0, false), fila(1, false), fila(2, true), fila(3, false)];
    expect(tramosTapa(filas, t(10))).toEqual([
      tramo(0, 2, false),
      tramo(2, 3, true),
      tramo(3, 4, false),
    ]);
  });

  it('deja un hueco cuando el nodo calla más de 5 minutos', () => {
    expect(tramosTapa([fila(0, false), fila(20, false)], t(30))).toEqual([
      tramo(0, 1, false),
      tramo(20, 21, false),
    ]);
  });

  it('no inventa estado cuando el nodo no lo informa', () => {
    expect(tramosTapa([fila(0, null), fila(1, true)], t(1))).toEqual([tramo(1, 1, true)]);
  });
});
