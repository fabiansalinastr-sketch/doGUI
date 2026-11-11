import { type DishOptionGroup, parseToCents } from '@dogui/shared';

/** Grupo en edición: el precio extra se escribe como texto ("1,50") y se convierte al guardar. */
export interface EditableGroup {
  id: string;
  name: string;
  required: boolean;
  max: string;
  options: { id: string; name: string; price: string; available: boolean }[];
}

const priceText = (cents: number) => (cents ? (cents / 100).toFixed(2).replace('.', ',') : '');

export const toEditable = (groups: DishOptionGroup[]): EditableGroup[] =>
  groups.map((g) => ({
    id: g.id,
    name: g.name,
    required: g.min > 0,
    max: String(g.max),
    options: g.options.map((o) => ({
      id: o.id,
      name: o.name,
      price: priceText(o.priceCents),
      available: o.available,
    })),
  }));

/** Convierte lo editado a grupos para la API, o un mensaje si algo no es válido. */
export function fromEditable(groups: EditableGroup[]): DishOptionGroup[] | string {
  const out: DishOptionGroup[] = [];
  for (const g of groups) {
    // Si piden elegir más de las que hay, se ajusta al total de opciones.
    const max = Math.min(Number(g.max), Math.max(g.options.length, 1));
    if (!Number.isInteger(max) || max < 1)
      return `«${g.name || 'Grupo'}»: el máximo debe ser 1 o más.`;
    const options = [];
    for (const o of g.options) {
      const cents = o.price.trim() ? parseToCents(o.price) : 0;
      if (cents === null || cents < 0) return `«${o.name || 'Opción'}»: revisa el precio extra.`;
      options.push({ id: o.id, name: o.name.trim(), priceCents: cents, available: o.available });
    }
    out.push({ id: g.id, name: g.name.trim(), min: g.required ? 1 : 0, max, options });
  }
  return out;
}
