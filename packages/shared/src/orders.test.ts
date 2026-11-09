import { describe, expect, it } from 'vitest';
import { splitByStation } from './orders';
import { combinedStatus, normalizeGuestName } from './orders';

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

describe('combinedStatus (plato en varias estaciones)', () => {
  it.each([
    [['PENDIENTE', 'PENDIENTE'], 'PENDIENTE'],
    [['EN_PREPARACION', 'PENDIENTE'], 'EN_PREPARACION'],
    [['LISTO', 'PENDIENTE'], 'EN_PREPARACION'],
    [['LISTO', 'LISTO'], 'LISTO'],
    [['LISTO', 'ENTREGADO'], 'LISTO'],
    [['ENTREGADO', 'ENTREGADO'], 'ENTREGADO'],
    [['CANCELADO', 'CANCELADO'], 'CANCELADO'],
    [['LISTO'], 'LISTO'],
  ] as const)('%j → %s', (statuses, expected) => {
    expect(combinedStatus(statuses)).toBe(expected);
  });
});

describe('normalizeGuestName', () => {
  it('quita espacios de más y deja null si está vacío', () => {
    expect(normalizeGuestName('  Sr.   López ')).toBe('Sr. López');
    expect(normalizeGuestName('   ')).toBeNull();
    expect(normalizeGuestName(null)).toBeNull();
    expect(normalizeGuestName('x'.repeat(80))).toHaveLength(60);
  });
});
