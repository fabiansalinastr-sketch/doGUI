import { describe, expect, it } from 'vitest';
import { moveItem, normalize } from './text';

describe('normalize', () => {
  it('quita tildes y mayúsculas para buscar', () => {
    expect(normalize('Ceviche de CAMARÓN')).toBe('ceviche de camaron');
    expect(normalize('Llapingachos con maní')).toContain('mani');
    expect(normalize('Ñ')).toBe('n');
  });
});

describe('moveItem', () => {
  it('sube y baja elementos sin mutar la lista original', () => {
    const list = ['a', 'b', 'c'];
    expect(moveItem(list, 2, 1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(list, 0, 1)).toEqual(['b', 'a', 'c']);
    expect(list).toEqual(['a', 'b', 'c']);
  });
});
