import { describe, expect, it } from 'vitest';
import { addDish, addLines, emptyCart, toItems } from './cart';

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

describe('platos con opciones', () => {
  const picana = { id: 'p', name: 'Picaña', priceCents: 1200 };
  it('el precio incluye los extras y cada combinación es otra línea', () => {
    let cart = addDish(emptyCart(), picana, {
      optionIds: ['pat', 'huevo'],
      label: 'Patacones · + Huevo',
      extraCents: 100,
    });
    cart = addDish(cart, picana, {
      optionIds: ['huevo', 'pat'],
      label: 'Patacones · + Huevo',
      extraCents: 100,
    });
    cart = addDish(cart, picana, { optionIds: ['ens'], label: 'Ensalada', extraCents: 0 });
    expect(cart.lines.map((l) => [l.quantity, l.priceCents, l.options])).toEqual([
      [2, 1300, 'Patacones · + Huevo'],
      [1, 1200, 'Ensalada'],
    ]);
    expect(toItems(cart)[0]).toMatchObject({ optionIds: ['pat', 'huevo'] });
    expect(toItems(addDish(emptyCart(), picana))[0]).not.toHaveProperty('optionIds');
  });
});
