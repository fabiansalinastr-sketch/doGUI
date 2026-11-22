import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ShoppingBag,
} from 'lucide-react';
import {
  type CartaDishDto,
  type CartaRequestItem,
  formatCents,
  MAX_NOTES_LENGTH,
  resolveOptions,
} from '@dogui/shared';
import { OptionGroupsPicker } from '@/components/OptionGroupsPicker';
import { useEffect, useRef, useState } from 'react';
import { CartaPhoto } from './CartaPhoto';
import { Stepper } from './CartaSheets';

export interface ViewerDish extends CartaDishDto {
  categoryName: string;
}

/**
 * Ficha del plato a pantalla completa: la foto ocupa todo, encima la información con un
 * degradado. Se desliza a los lados para pasar al plato anterior o siguiente. «Ver más» abre la
 * descripción, las opciones rápidas, las indicaciones y la cantidad.
 */
export function DishViewer({
  dishes,
  index,
  canOrder,
  allowNotes,
  maxUnits,
  cartUnits,
  onIndex,
  onClose,
  onAdd,
  onOpenCart,
}: {
  dishes: ViewerDish[];
  index: number;
  canOrder: boolean;
  /** El dueño permite que el cliente escriba indicaciones libres (Ajustes → Carta QR). */
  allowNotes: boolean;
  maxUnits: number;
  cartUnits: number;
  onIndex(i: number): void;
  onClose(): void;
  onAdd(item: CartaRequestItem & { options: string | null; extraCents: number }): void;
  onOpenCart(): void;
}) {
  const dish = dishes[index]!;
  const [expanded, setExpanded] = useState(false);
  const [qty, setQty] = useState(1);
  const [chips, setChips] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [optionIds, setOptionIds] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);

  // Cada plato empieza limpio.
  useEffect(() => {
    setQty(1);
    setChips([]);
    setNote('');
    setOptionIds([]);
    setTried(false);
  }, [dish.id]);

  const go = (d: number) => {
    const next = index + d;
    if (next >= 0 && next < dishes.length) onIndex(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const notes = [...chips, allowNotes ? note.trim() : '']
    .filter(Boolean)
    .join(', ')
    .slice(0, MAX_NOTES_LENGTH);
  const orderable = canOrder && dish.available && maxUnits > 0;
  const hasMore = !!dish.description || orderable;
  const groups = dish.optionGroups ?? [];
  const picked = resolveOptions(dish.name, groups, optionIds);
  const unitCents = dish.priceCents + (picked.ok ? picked.extraCents : 0);

  function add() {
    if (!picked.ok) {
      // Falta algo obligatorio: se abre el detalle y se marca lo que falta.
      setExpanded(true);
      setTried(true);
      return;
    }
    onAdd({
      dishId: dish.id,
      quantity: qty,
      notes: notes || null,
      optionIds: picked.selected.map((o) => o.id),
      options: picked.label,
      extraCents: picked.extraCents,
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={dish.name}
      className="modal-backdrop fixed inset-0 z-40 overflow-hidden bg-black text-white"
      onTouchStart={(e) => {
        const t = e.touches[0]!;
        touch.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={(e) => {
        const start = touch.current;
        touch.current = null;
        if (!start || expanded) return;
        const t = e.changedTouches[0]!;
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        // Deslizar a los lados (no al desplazarse verticalmente).
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
      }}
    >
      {/* Foto a pantalla completa (se reemplaza con un fundido al cambiar de plato). */}
      <CartaPhoto
        key={dish.id}
        url={dish.photoUrl}
        name={dish.name}
        className="dish-in absolute inset-0 h-full w-full"
        muted={!dish.available}
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/60 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[70%] bg-gradient-to-t from-black via-black/75 to-transparent" />

      {/* Barra superior */}
      <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Volver a la carta"
          className="flex h-12 w-12 items-center justify-center rounded-full bg-black/45 ring-1 ring-white/15 backdrop-blur-md active:scale-95"
        >
          <ArrowLeft className="h-6 w-6" aria-hidden />
        </button>
        <span className="rounded-full bg-black/45 px-3 py-1 text-sm font-bold tabular-nums ring-1 ring-white/15 backdrop-blur-md">
          {index + 1} / {dishes.length}
        </span>
        <button
          type="button"
          onClick={onOpenCart}
          aria-label="Ver mi pedido"
          disabled={cartUnits === 0}
          className="relative flex h-12 w-12 items-center justify-center rounded-full bg-black/45 ring-1 ring-white/15 backdrop-blur-md active:scale-95 disabled:opacity-60"
        >
          <ShoppingBag className="h-6 w-6" aria-hidden />
          {cartUnits > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-carta-accent px-1 text-xs font-extrabold text-carta-on-accent">
              {cartUnits}
            </span>
          )}
        </button>
      </div>
      <span className="absolute left-4 top-[calc(max(1rem,env(safe-area-inset-top))+3.75rem)] rounded-full bg-black/45 px-3 py-1 text-xs font-extrabold uppercase tracking-[0.12em] ring-1 ring-white/15 backdrop-blur-md">
        {dish.categoryName}
      </span>

      {/* Flechas (en pantallas grandes, donde no se desliza con el dedo). */}
      {index > 0 && (
        <button
          type="button"
          onClick={() => go(-1)}
          aria-label="Plato anterior"
          className="absolute left-3 top-1/2 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 backdrop-blur-md sm:flex"
        >
          <ChevronLeft className="h-7 w-7" aria-hidden />
        </button>
      )}
      {index < dishes.length - 1 && (
        <button
          type="button"
          onClick={() => go(1)}
          aria-label="Plato siguiente"
          className="absolute right-3 top-1/2 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 backdrop-blur-md sm:flex"
        >
          <ChevronRight className="h-7 w-7" aria-hidden />
        </button>
      )}

      {/* Información */}
      <div className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[78dvh] max-w-xl flex-col px-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div
          className={`flex flex-col gap-2 ${expanded ? 'overflow-y-auto overscroll-contain' : ''}`}
        >
          <span className="self-start rounded-full bg-black/50 px-4 py-1.5 text-xl font-extrabold tabular-nums ring-1 ring-white/15 backdrop-blur-md">
            {dish.available ? formatCents(dish.priceCents) : 'Agotado'}
          </span>
          <h2 className="carta-heading text-[30px] font-extrabold leading-tight [text-shadow:0_2px_12px_rgba(0,0,0,0.5)]">
            {dish.name}
          </h2>
          {dish.ingredients.length > 0 && (
            <p className="text-[13px] font-semibold leading-snug text-white/75">
              {dish.ingredients.join(' · ')}
            </p>
          )}

          {expanded && (
            <div className="mt-2 flex flex-col gap-4 pb-2">
              {dish.description && (
                <p className="leading-relaxed text-white/85">{dish.description}</p>
              )}
              {orderable && groups.length > 0 && (
                <OptionGroupsPicker
                  groups={groups}
                  selected={optionIds}
                  onChange={setOptionIds}
                  showMissing={tried}
                  tone="carta"
                />
              )}
              {orderable && dish.quickNotes.length > 0 && (
                <div>
                  <p className="mb-2 text-sm font-bold text-white/80">¿Cómo lo prefieres?</p>
                  <div className="flex flex-wrap gap-2">
                    {dish.quickNotes.map((n) => {
                      const on = chips.includes(n);
                      return (
                        <button
                          key={n}
                          type="button"
                          aria-pressed={on}
                          onClick={() =>
                            setChips((c) => (on ? c.filter((x) => x !== n) : [...c, n]))
                          }
                          className={`flex h-10 items-center gap-1.5 rounded-full px-4 text-[15px] font-bold ring-1 ring-inset transition-colors duration-150 ${
                            on
                              ? 'bg-carta-accent text-white ring-carta-accent'
                              : 'bg-black/35 text-white/85 ring-white/15 backdrop-blur'
                          }`}
                        >
                          {on && <Check className="h-4 w-4" aria-hidden />}
                          {n}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {orderable && (
                <>
                  {allowNotes && (
                    <input
                      value={note}
                      maxLength={MAX_NOTES_LENGTH}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Indicaciones (opcional): ej. sin cebolla"
                      aria-label="Indicaciones para la cocina"
                      className="h-12 w-full rounded-2xl bg-black/40 px-4 text-base ring-1 ring-inset ring-white/15 backdrop-blur placeholder:text-white/50 focus:outline-none focus:ring-2 focus:ring-carta-accent"
                    />
                  )}
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white/80">Cantidad</span>
                    <Stepper value={qty} onChange={setQty} min={1} max={Math.min(20, maxUnits)} />
                  </div>
                </>
              )}
            </div>
          )}

          {hasMore && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="flex items-center gap-1.5 self-start py-2 font-bold text-white/90"
            >
              <ChevronDown
                className={`h-5 w-5 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
                aria-hidden
              />
              {expanded ? 'Ver menos' : 'Ver más'}
            </button>
          )}
        </div>

        <div className="pt-2">
          {orderable ? (
            <button
              type="button"
              onClick={add}
              className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-carta-accent text-lg font-extrabold text-carta-on-accent shadow-lg shadow-black/40 active:scale-[0.98]"
            >
              + Agregar al pedido
              {qty > 1 || unitCents !== dish.priceCents ? ` · ${formatCents(unitCents * qty)}` : ''}
            </button>
          ) : (
            <p className="rounded-full bg-black/45 py-4 text-center font-bold text-white/80 backdrop-blur">
              {!dish.available
                ? 'Agotado por hoy'
                : canOrder
                  ? 'Tu pedido está lleno: envíalo primero'
                  : 'Pídeselo a tu mesero'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
