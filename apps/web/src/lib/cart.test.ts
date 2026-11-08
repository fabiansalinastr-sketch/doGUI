import { describe, expect, it } from 'vitest';
import {
  addDish,
  cartTotals,
  emptyCart,
  prepareSend,
  setNotes,
  setQuantity,
  splitOne,
  toggleQuickNote,
  toItems,
} from './cart';

const encebollado = { id: 'd1', name: 'Encebollado', priceCents: 550 };
const jugo = { id: 'd2', name: 'Jugo', priceCents: 200 };

describe('carrito del mesero', () => {
  it('agregar el mismo plato sin notas suma cantidad', () => {
    let c = addDish(emptyCart(), encebollado);
    c = addDish(c, encebollado);
    c = addDish(c, jugo);
    expect(c.lines.map((l) => [l.name, l.quantity])).toEqual([
      ['Encebollado', 2],
      ['Jugo', 1],
    ]);
    expect(cartTotals(c)).toEqual({ units: 3, cents: 1300 });
  });

  it('un plato con notas queda en su propia línea', () => {
    let c = addDish(emptyCart(), encebollado);
    c = setNotes(c, c.lines[0]!.clientId, 'Sin cebolla');
    c = addDish(c, encebollado);
    expect(c.lines.map((l) => [l.quantity, l.notes])).toEqual([
      [1, 'Sin cebolla'],
      [1, ''],
    ]);
  });

  it('separar una unidad crea una línea nueva para ponerle otra nota', () => {
    let c = setQuantity(addDish(emptyCart(), encebollado), '', 0);
    c = addDish(emptyCart(), encebollado);
    c = setQuantity(c, c.lines[0]!.clientId, 3);
    c = splitOne(c, c.lines[0]!.clientId);
    expect(c.lines.map((l) => l.quantity)).toEqual([2, 1]);
    expect(new Set(c.lines.map((l) => l.clientId)).size).toBe(2);
  });

  it('cantidad 0 quita la línea y el máximo es 50', () => {
    let c = addDish(emptyCart(), jugo);
    c = setQuantity(c, c.lines[0]!.clientId, 99);
    expect(c.lines[0]!.quantity).toBe(50);
    c = setQuantity(c, c.lines[0]!.clientId, 0);
    expect(c.lines).toHaveLength(0);
  });

  it('los ids del envío se conservan en reintentos y se renuevan si se edita', () => {
    let c = prepareSend(addDish(emptyCart(), jugo));
    const ids = [c.orderClientId, c.roundClientId];
    expect(prepareSend(c).orderClientId).toBe(ids[0]);
    expect(prepareSend(c).roundClientId).toBe(ids[1]);
    c = addDish(c, jugo);
    expect(c.orderClientId).toBeNull();
  });

  it('toItems limpia notas vacías', () => {
    const c = addDish(emptyCart(), jugo);
    expect(toItems(c)).toEqual([
      { clientId: c.lines[0]!.clientId, dishId: 'd2', quantity: 1, notes: null },
    ]);
  });

  it('notas rápidas se agregan y se quitan', () => {
    expect(toggleQuickNote('', 'Sin cebolla')).toBe('Sin cebolla');
    expect(toggleQuickNote('Sin cebolla', 'Para llevar')).toBe('Sin cebolla, Para llevar');
    expect(toggleQuickNote('Sin cebolla, Para llevar', 'sin cebolla')).toBe('Para llevar');
  });
});
