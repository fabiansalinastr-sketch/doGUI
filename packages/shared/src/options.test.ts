import { describe, expect, it } from 'vitest';
import {
  type DishOptionGroup,
  groupRuleLabel,
  resolveOptions,
  validateOptionGroups,
} from './options';

const groups: DishOptionGroup[] = [
  {
    id: 'g1',
    name: 'Guarnición',
    min: 1,
    max: 1,
    options: [
      { id: 'ens', name: 'Ensalada', priceCents: 0, available: true },
      { id: 'pat', name: 'Patacones', priceCents: 0, available: true },
      { id: 'pap', name: 'Papas', priceCents: 0, available: false },
    ],
  },
  {
    id: 'g2',
    name: 'Extras',
    min: 0,
    max: 2,
    options: [
      { id: 'huevo', name: 'Huevo frito', priceCents: 100, available: true },
      { id: 'queso', name: 'Queso', priceCents: 75, available: true },
      { id: 'chimi', name: 'Chimichurri', priceCents: 0, available: true },
    ],
  },
];

describe('opciones del plato', () => {
  it('obligatorio: sin elegir la guarnición no se puede pedir', () => {
    const r = resolveOptions('Picaña', groups, []);
    expect(r).toEqual({ ok: false, error: 'Picaña: falta elegir guarnición.' });
  });

  it('suma los extras y arma el texto para cocina en el orden del menú', () => {
    const r = resolveOptions('Picaña', groups, ['queso', 'pat', 'huevo']);
    expect(r).toEqual({
      ok: true,
      extraCents: 175,
      label: 'Patacones · + Huevo frito · + Queso',
      selected: [
        { id: 'pat', group: 'Guarnición', name: 'Patacones', priceCents: 0 },
        { id: 'huevo', group: 'Extras', name: 'Huevo frito', priceCents: 100 },
        { id: 'queso', group: 'Extras', name: 'Queso', priceCents: 75 },
      ],
    });
  });

  it('respeta el máximo, las agotadas, los ids desconocidos y las repetidas', () => {
    expect(resolveOptions('Picaña', groups, ['ens', 'pat'])).toMatchObject({ ok: false });
    expect(resolveOptions('Picaña', groups, ['pap'])).toEqual({
      ok: false,
      error: 'Picaña: «Papas» está agotado.',
    });
    expect(resolveOptions('Picaña', groups, ['ens', 'otra'])).toMatchObject({ ok: false });
    expect(resolveOptions('Picaña', groups, ['ens', 'ens'])).toMatchObject({ ok: false });
    expect(resolveOptions('Picaña', groups, ['ens', 'huevo', 'queso', 'chimi'])).toMatchObject({
      ok: false,
      error: 'Picaña: en extras se eligen hasta 2.',
    });
  });

  it('un plato sin opciones no acepta opciones', () => {
    expect(resolveOptions('Sopa', null, [])).toEqual({
      ok: true,
      selected: [],
      extraCents: 0,
      label: null,
    });
    expect(resolveOptions('Sopa', null, ['x'])).toMatchObject({ ok: false });
  });

  it('valida la configuración y describe la regla', () => {
    expect(validateOptionGroups(groups)).toBeNull();
    expect(validateOptionGroups([{ ...groups[0]!, min: 2, max: 1 }])).toMatch(/mínimo/);
    expect(validateOptionGroups([{ ...groups[0]!, max: 5 }])).toMatch(/más opciones/);
    expect(validateOptionGroups([{ ...groups[0]!, options: [] }])).toMatch(/no tiene/);
    expect(groupRuleLabel({ min: 1, max: 1 })).toBe('Elige 1');
    expect(groupRuleLabel({ min: 0, max: 3 })).toBe('Opcional, hasta 3');
    expect(groupRuleLabel({ min: 1, max: 2 })).toBe('Elige de 1 a 2');
  });
});
