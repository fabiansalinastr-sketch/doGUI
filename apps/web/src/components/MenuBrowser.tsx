import { type DishDto, formatCents, type MenuResponse } from '@dogui/shared';
import { useMemo, useState } from 'react';
import { DishPhoto } from './DishPhoto';
import { normalize } from '@/lib/text';

interface Props {
  menu: MenuResponse;
  /** Acción opcional por plato (en la etapa 5: agregar al pedido). */
  renderAction?(dish: DishDto): React.ReactNode;
}

/**
 * Menú navegable para el mesero: buscador + filtro por categoría.
 * Solo muestra platos disponibles; si cocina agota uno, desaparece al instante.
 */
export function MenuBrowser({ menu, renderAction }: Props) {
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);

  // Si ningún plato tiene foto no se reservan cuadros vacíos; si alguno tiene, todos llevan su
  // cuadro (con ícono cuando falta) para que los nombres queden alineados.
  const withPhotos = useMemo(
    () => menu.categories.some((c) => c.dishes.some((d) => d.photoUrl)),
    [menu],
  );
  const sections = useMemo(() => {
    const q = normalize(query.trim());
    return menu.categories
      .filter((c) => !categoryId || c.id === categoryId)
      .map((c) => ({
        ...c,
        dishes: c.dishes.filter(
          (d) =>
            d.available &&
            (!q ||
              normalize(d.name).includes(q) ||
              normalize(d.description).includes(q) ||
              d.ingredients.some((i) => normalize(i).includes(q))),
        ),
      }))
      .filter((c) => c.dishes.length > 0);
  }, [menu, query, categoryId]);

  return (
    <div className="flex flex-col gap-3">
      <div className="sticky top-[57px] z-30 flex flex-col gap-3 bg-slate-950 pb-2 pt-1">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar plato o ingrediente…"
          aria-label="Buscar en el menú"
          className="min-h-touch w-full rounded-xl border border-slate-700 bg-slate-900 px-4 text-lg outline-none focus:border-brand-500"
        />
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist">
          <CategoryChip active={categoryId === null} onClick={() => setCategoryId(null)}>
            Todo
          </CategoryChip>
          {menu.categories.map((c) => (
            <CategoryChip
              key={c.id}
              active={categoryId === c.id}
              onClick={() => setCategoryId(c.id)}
            >
              {c.name}
            </CategoryChip>
          ))}
        </div>
      </div>

      {sections.length === 0 && (
        <p className="py-10 text-center text-lg text-slate-400">No hay platos que coincidan.</p>
      )}

      {sections.map((c) => (
        <section key={c.id} className="flex flex-col gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-400">{c.name}</h2>
          <ul className="flex flex-col gap-2">
            {c.dishes.map((d) => (
              <li key={d.id} className="flex items-start gap-3 rounded-2xl bg-slate-900 p-3 sm:p-4">
                {withPhotos && <DishPhoto url={d.photoUrl} name={d.name} />}
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-lg font-bold leading-tight">{d.name}</p>
                    <p className="shrink-0 text-lg font-bold text-brand-500">
                      {formatCents(d.priceCents)}
                    </p>
                  </div>
                  {d.description && <p className="mt-1 text-slate-300">{d.description}</p>}
                  {d.ingredients.length > 0 && (
                    <p className="mt-1 text-sm text-slate-500">{d.ingredients.join(' · ')}</p>
                  )}
                </div>
                {renderAction?.(d)}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function CategoryChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick(): void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`min-h-touch shrink-0 rounded-full px-5 font-semibold transition ${
        active ? 'bg-brand-700 text-white' : 'bg-slate-800 text-slate-200'
      }`}
    >
      {children}
    </button>
  );
}
