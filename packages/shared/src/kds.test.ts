import { describe, expect, it } from 'vitest';
import { canKdsTransition, groupReadyByTable, type ReadyItemDto } from './kds';

describe('transiciones en cocina', () => {
  it.each([
    ['PENDIENTE', 'EN_PREPARACION', true],
    ['PENDIENTE', 'LISTO', true],
    ['EN_PREPARACION', 'LISTO', true],
    ['EN_PREPARACION', 'EN_PREPARACION', false],
    ['LISTO', 'EN_PREPARACION', false],
    ['LISTO', 'LISTO', false],
    ['ENTREGADO', 'LISTO', false],
    ['CANCELADO', 'EN_PREPARACION', false],
    ['CANCELADO', 'LISTO', false],
  ] as const)('%s → %s: %s', (from, to, ok) => {
    expect(canKdsTransition(from, to)).toBe(ok);
  });
});

describe('groupReadyByTable', () => {
  const item = (id: string, table: string, readyAt: string): ReadyItemDto => ({
    id,
    orderId: `o-${table}`,
    orderNumber: 1,
    tableId: table,
    tableName: `Mesa ${table}`,
    waiterId: 'w',
    dishName: id,
    quantity: 1,
    notes: null,
    options: null,
    stationName: 'Cocina',
    readyAt,
  });

  it('agrupa por mesa en orden de llegada', () => {
    const groups = groupReadyByTable([
      item('c', '5', '2026-01-01T10:03:00Z'),
      item('a', '2', '2026-01-01T10:01:00Z'),
      item('b', '5', '2026-01-01T10:02:00Z'),
    ]);
    expect(groups.map((g) => [g.tableName, g.items.map((i) => i.id)])).toEqual([
      ['Mesa 2', ['a']],
      ['Mesa 5', ['b', 'c']],
    ]);
  });
});
