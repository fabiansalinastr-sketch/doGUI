import { describe, expect, it } from 'vitest';
import { customerStage } from './carta';

describe('etapa del pedido para el cliente', () => {
  it('sin confirmar es «recibido»; rechazado es «no se pudo tomar»', () => {
    expect(customerStage('PENDIENTE', [])).toBe('RECIBIDO');
    expect(customerStage('RECHAZADA', [])).toBe('RECHAZADO');
  });

  it('avanza con el estado de los platos (ignora los cancelados)', () => {
    expect(customerStage('CONFIRMADA', ['PENDIENTE', 'PENDIENTE'])).toBe('CONFIRMADO');
    expect(customerStage('CONFIRMADA', ['EN_PREPARACION', 'PENDIENTE'])).toBe('PREPARANDO');
    expect(customerStage('CONFIRMADA', ['LISTO', 'PENDIENTE'])).toBe('PREPARANDO');
    expect(customerStage('CONFIRMADA', ['LISTO', 'ENTREGADO', 'CANCELADO'])).toBe('EN_CAMINO');
    expect(customerStage('CONFIRMADA', ['ENTREGADO', 'CANCELADO'])).toBe('ENTREGADO');
    expect(customerStage('CONFIRMADA', ['CANCELADO'])).toBe('CANCELADO');
  });
});
