import { describe, expect, it } from 'vitest';
import { addDish, addLines, emptyCart } from './cart';

describe('repetir ronda', () => {
  const ronda = [
    { dishId: 'a', name: 'Cerveza', priceCents: 300, quantity: 2, notes: '' },
    { dishId: 'b', name: 'Churrasco', priceCents: 950, quantity: 1, notes: 'Término medio' },
  ];

  it('agrega los platos con sus notas', () => {
    const c = addLines(emptyCart(), ronda);
    expect(c.lines.map((l) => [l.name, l.quantity, l.notes])).toEqual([
      ['Cerveza', 2, ''],
      ['Churrasco', 1, 'Término medio'],
    ]);
    expect(new Set(c.lines.map((l) => l.clientId)).size).toBe(2);
  });

  it('suma a una línea igual que ya estaba en el carrito', () => {
    const c0 = addDish(emptyCart(), { id: 'a', name: 'Cerveza', priceCents: 300 });
    const c = addLines(c0, ronda);
    expect(c.lines.find((l) => l.dishId === 'a')?.quantity).toBe(3);
    expect(c.lines).toHaveLength(2);
  });
});
