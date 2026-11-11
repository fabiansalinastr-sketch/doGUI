import { Check } from 'lucide-react';
import { type DishOptionGroup, formatCents, groupRuleLabel } from '@dogui/shared';

/**
 * Elegir las opciones de un plato. Grupos de 1 se comportan como radio (tocar otra cambia la
 * elección); los de varias, como casillas con tope. Los obligatorios sin elegir se marcan.
 * `tone`: «staff» para las pantallas del personal, «carta» para la carta del cliente.
 */
export function OptionGroupsPicker({
  groups,
  selected,
  onChange,
  showMissing,
  tone = 'staff',
}: {
  groups: DishOptionGroup[];
  selected: string[];
  onChange(ids: string[]): void;
  /** Resalta los grupos obligatorios que faltan (tras intentar agregar). */
  showMissing?: boolean;
  tone?: 'staff' | 'carta';
}) {
  const carta = tone === 'carta';

  function toggle(g: DishOptionGroup, optionId: string) {
    const inGroup = new Set(g.options.map((o) => o.id));
    const mine = selected.filter((id) => inGroup.has(id));
    const others = selected.filter((id) => !inGroup.has(id));
    if (mine.includes(optionId)) {
      onChange([...others, ...mine.filter((id) => id !== optionId)]);
    } else if (g.max === 1) {
      onChange([...others, optionId]);
    } else if (mine.length < g.max) {
      onChange([...others, ...mine, optionId]);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {groups.map((g) => {
        const count = g.options.filter((o) => selected.includes(o.id)).length;
        const missing = count < g.min;
        return (
          <fieldset key={g.id} className="flex flex-col gap-2">
            <legend className="mb-2 flex w-full items-baseline justify-between gap-2">
              <span className={`font-extrabold ${carta ? 'text-white' : 'text-slate-100'}`}>
                {g.name}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${
                  missing && showMissing
                    ? 'bg-red-500 text-white'
                    : g.min > 0
                      ? carta
                        ? 'bg-carta-accent/25 text-carta-accent-text'
                        : 'bg-brand-700/40 text-brand-200'
                      : carta
                        ? 'bg-white/10 text-white/70'
                        : 'bg-slate-800 text-slate-300'
                }`}
              >
                {missing && showMissing ? 'Falta elegir' : groupRuleLabel(g)}
              </span>
            </legend>
            <div className="flex flex-col gap-1.5">
              {g.options.map((o) => {
                const on = selected.includes(o.id);
                const full = !on && g.max > 1 && count >= g.max;
                return (
                  <button
                    key={o.id}
                    type="button"
                    role={g.max === 1 ? 'radio' : 'checkbox'}
                    aria-checked={on}
                    disabled={!o.available || full}
                    onClick={() => toggle(g, o.id)}
                    className={`flex min-h-12 items-center gap-3 rounded-2xl px-4 py-2 text-left ring-1 ring-inset transition-colors duration-150 disabled:opacity-45 ${
                      on
                        ? carta
                          ? 'bg-carta-accent/25 ring-carta-accent'
                          : 'bg-brand-600/25 ring-brand-500'
                        : carta
                          ? 'bg-black/35 ring-white/15 backdrop-blur'
                          : 'bg-slate-800 ring-slate-700'
                    }`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center ${
                        g.max === 1 ? 'rounded-full' : 'rounded-md'
                      } ${on ? (carta ? 'bg-carta-accent text-carta-on-accent' : 'bg-brand-500 text-slate-950') : 'ring-2 ring-inset ring-white/30'}`}
                    >
                      {on && <Check className="h-4 w-4" strokeWidth={3} aria-hidden />}
                    </span>
                    <span className="flex-1 font-bold">
                      {o.name}
                      {!o.available && (
                        <span className="ml-2 text-sm font-semibold">(agotado)</span>
                      )}
                    </span>
                    {o.priceCents > 0 && (
                      <span
                        className={`shrink-0 font-bold ${carta ? 'text-carta-accent-text' : 'text-brand-300'}`}
                      >
                        + {formatCents(o.priceCents)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
