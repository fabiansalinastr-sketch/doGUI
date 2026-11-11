/**
 * Opciones de un plato: grupos como «Guarnición (elige 1)», «Término (elige 1)» o «Extras (hasta
 * 3)». Cada opción puede sumar un precio. Se guardan en el plato; al pedir se valida la elección
 * y el ítem queda con el precio final y un texto para cocina («Patacones · Término medio · +
 * Huevo»).
 */

export interface DishOption {
  id: string;
  name: string;
  /** Lo que suma al precio del plato (0 = sin costo). */
  priceCents: number;
  /** Agotada por hoy: no se puede elegir. */
  available: boolean;
}

export interface DishOptionGroup {
  id: string;
  name: string;
  /** Mínimo a elegir (1 = obligatorio). */
  min: number;
  /** Máximo a elegir. */
  max: number;
  options: DishOption[];
}

export const MAX_OPTION_GROUPS = 6;
export const MAX_OPTIONS_PER_GROUP = 15;
export const MAX_OPTION_NAME_LENGTH = 40;

/** Opción elegida, copiada en el ítem del pedido (no cambia si luego se edita el menú). */
export interface SelectedOption {
  id: string;
  group: string;
  name: string;
  priceCents: number;
}

export type ResolvedOptions =
  | { ok: true; selected: SelectedOption[]; extraCents: number; label: string | null }
  | { ok: false; error: string };

/** Texto corto para cocina y comprobante: las que suman precio llevan «+». */
export function optionsLabel(selected: readonly SelectedOption[]): string | null {
  if (selected.length === 0) return null;
  return selected.map((o) => (o.priceCents > 0 ? `+ ${o.name}` : o.name)).join(' · ');
}

/** «Elige 1», «Elige hasta 3», «Elige de 1 a 2», «Opcional». */
export function groupRuleLabel(g: Pick<DishOptionGroup, 'min' | 'max'>): string {
  if (g.min === 0) return g.max === 1 ? 'Opcional, elige 1' : `Opcional, hasta ${g.max}`;
  if (g.min === g.max) return `Elige ${g.min}`;
  return `Elige de ${g.min} a ${g.max}`;
}

/**
 * Valida la elección contra los grupos del plato: ids conocidos, opciones disponibles, sin
 * repetir y dentro del mínimo/máximo de cada grupo. Devuelve lo elegido en el orden del menú.
 */
export function resolveOptions(
  dishName: string,
  groups: readonly DishOptionGroup[] | null | undefined,
  optionIds: readonly string[] | null | undefined,
): ResolvedOptions {
  const ids = optionIds ?? [];
  const list = groups ?? [];
  if (new Set(ids).size !== ids.length) {
    return { ok: false, error: `${dishName}: hay opciones repetidas.` };
  }
  const chosen = new Set(ids);
  const known = new Set(list.flatMap((g) => g.options.map((o) => o.id)));
  if (ids.some((id) => !known.has(id))) {
    return { ok: false, error: `${dishName}: alguna opción ya no existe. Vuelve a elegir.` };
  }
  const selected: SelectedOption[] = [];
  for (const g of list) {
    const picked = g.options.filter((o) => chosen.has(o.id));
    const out = picked.find((o) => !o.available);
    if (out) return { ok: false, error: `${dishName}: «${out.name}» está agotado.` };
    if (picked.length < g.min) {
      return { ok: false, error: `${dishName}: falta elegir ${g.name.toLowerCase()}.` };
    }
    if (picked.length > g.max) {
      return {
        ok: false,
        error: `${dishName}: en ${g.name.toLowerCase()} se eligen hasta ${g.max}.`,
      };
    }
    for (const o of picked) {
      selected.push({ id: o.id, group: g.name, name: o.name, priceCents: o.priceCents });
    }
  }
  return {
    ok: true,
    selected,
    extraCents: selected.reduce((s, o) => s + o.priceCents, 0),
    label: optionsLabel(selected),
  };
}

/** Problemas de configuración de los grupos (para el formulario del menú y la API). */
export function validateOptionGroups(groups: readonly DishOptionGroup[]): string | null {
  if (groups.length > MAX_OPTION_GROUPS) return `Hasta ${MAX_OPTION_GROUPS} grupos de opciones.`;
  const ids = new Set<string>();
  for (const g of groups) {
    if (!g.name.trim()) return 'Cada grupo necesita un nombre (ej.: Guarnición).';
    if (g.options.length === 0) return `«${g.name}» no tiene opciones.`;
    if (g.options.length > MAX_OPTIONS_PER_GROUP) {
      return `«${g.name}»: hasta ${MAX_OPTIONS_PER_GROUP} opciones.`;
    }
    if (g.max < 1 || g.min < 0 || g.min > g.max) {
      return `«${g.name}»: el mínimo no puede ser mayor que el máximo.`;
    }
    if (g.max > g.options.length) {
      return `«${g.name}»: no se pueden elegir más opciones de las que hay.`;
    }
    for (const o of g.options) {
      if (!o.name.trim()) return `«${g.name}»: hay una opción sin nombre.`;
      if (ids.has(o.id) || ids.has(g.id)) return 'Hay opciones repetidas.';
      ids.add(o.id);
    }
    ids.add(g.id);
  }
  return null;
}
