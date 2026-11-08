import { describe, expect, it } from 'vitest';
import { splitByStation } from './orders';

describe('splitByStation (división del pedido por estación)', () => {
  const items = [
    { name: 'Encebollado', stationId: 'cocina' },
    { name: 'Churrasco', stationId: 'parrilla' },
    { name: 'Jugo', stationId: 'cocina' },
    { name: 'Chuzos', stationId: 'parrilla' },
    { name: 'Ceviche', stationId: 'cocina' },
  ];

  it('agrupa por estación conservando el orden de pedido', () => {
    expect(splitByStation(items)).toEqual([
      { stationId: 'cocina', items: [items[0], items[2], items[4]] },
      { stationId: 'parrilla', items: [items[1], items[3]] },
    ]);
  });

  it('cada ítem queda exactamente en un grupo', () => {
    const total = splitByStation(items).reduce((n, g) => n + g.items.length, 0);
    expect(total).toBe(items.length);
  });

  it('una sola estación → un solo grupo', () => {
    expect(splitByStation([items[0]!, items[2]!])).toHaveLength(1);
  });

  it('sin ítems → sin grupos', () => {
    expect(splitByStation([])).toEqual([]);
  });
});
