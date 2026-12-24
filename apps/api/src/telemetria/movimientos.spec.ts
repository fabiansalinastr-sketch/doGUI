import { movimientos } from './movimientos';

const fila = (seg: number, event: string) => ({
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, seg)),
  event,
});

describe('movimientos', () => {
  it('deja solo golpes y movimientos y junta las repeticiones del mismo aviso', () => {
    const filas = [
      fila(0, 'OK'),
      fila(1, 'GOLPE'),
      fila(2, 'GOLPE'),
      fila(3, 'TAPA_ABIERTA'),
      fila(40, 'GOLPE'),
      fila(41, 'MOVIMIENTO'),
    ];
    expect(movimientos(filas).map((m) => `${m.t.slice(17, 19)} ${m.tipo}`)).toEqual([
      '01 GOLPE',
      '40 GOLPE',
      '41 MOVIMIENTO',
    ]);
  });
});
