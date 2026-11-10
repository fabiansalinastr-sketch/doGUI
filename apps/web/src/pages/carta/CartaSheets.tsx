import { Check, Minus, Plus, Trash2, X } from 'lucide-react';
import {
  type CartaDishDto,
  type CartaRequestDto,
  type CartaRequestItem,
  CUSTOMER_STAGE_LABELS,
  CUSTOMER_STAGE_STEPS,
  formatCents,
  formatRate,
  MAX_GUEST_NAME_LENGTH,
  MAX_NOTES_LENGTH,
} from '@dogui/shared';
import { type ReactNode, useEffect, useState } from 'react';
import { type CartaLine } from '@/lib/carta';
import { CartaPhoto } from './CartaPhoto';

/** Panel que sube desde abajo (en celular ocupa casi toda la pantalla). */
function SheetFrame({
  title,
  onClose,
  children,
  footer,
  bare,
}: {
  title: string;
  onClose(): void;
  children: ReactNode;
  footer?: ReactNode;
  /** Sin encabezado (la ficha del plato pone su propia foto arriba). */
  bare?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop fixed inset-0 z-40 flex items-end justify-center bg-black/60 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="modal-panel relative flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-[28px] bg-[#111829] text-[#f4f1ea] ring-1 ring-white/10"
      >
        {bare ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="absolute right-4 top-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur"
          >
            <X className="h-6 w-6" aria-hidden />
          </button>
        ) : (
          <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
            <h2 className="text-xl font-extrabold">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.06]"
            >
              <X className="h-6 w-6" aria-hidden />
            </button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto overscroll-contain">{children}</div>
        {footer && (
          <div className="border-t border-white/[0.06] px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

function Stepper({
  value,
  onChange,
  min,
  max,
}: {
  value: number;
  onChange(v: number): void;
  min: number;
  max: number;
}) {
  const btn =
    'flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.08] disabled:opacity-40 active:scale-95';
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        className={btn}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
        aria-label="Uno menos"
      >
        {min === 0 && value === 1 ? (
          <Trash2 className="h-5 w-5 text-red-300" aria-hidden />
        ) : (
          <Minus className="h-5 w-5" aria-hidden />
        )}
      </button>
      <span className="w-6 text-center text-lg font-extrabold tabular-nums">{value}</span>
      <button
        type="button"
        className={btn}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
        aria-label="Uno más"
      >
        <Plus className="h-5 w-5" aria-hidden />
      </button>
    </div>
  );
}

// ─────────────────────────── Ficha del plato ───────────────────────────

export function DishSheet({
  dish,
  canOrder,
  maxUnits,
  onClose,
  onAdd,
}: {
  dish: CartaDishDto;
  canOrder: boolean;
  maxUnits: number;
  onClose(): void;
  onAdd(item: CartaRequestItem): void;
}) {
  const [qty, setQty] = useState(1);
  const [chips, setChips] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const notes = [...chips, note.trim()].filter(Boolean).join(', ').slice(0, MAX_NOTES_LENGTH);
  const orderable = canOrder && dish.available && maxUnits > 0;

  return (
    <SheetFrame
      title={dish.name}
      onClose={onClose}
      bare
      footer={
        orderable ? (
          <div className="flex items-center gap-4">
            <Stepper value={qty} onChange={setQty} min={1} max={Math.min(20, maxUnits)} />
            <button
              type="button"
              onClick={() => onAdd({ dishId: dish.id, quantity: qty, notes: notes || null })}
              className="flex h-14 flex-1 items-center justify-between rounded-2xl bg-brand-600 px-5 text-lg font-extrabold text-white active:scale-[0.98]"
            >
              <span>Agregar</span>
              <span>{formatCents(dish.priceCents * qty)}</span>
            </button>
          </div>
        ) : !dish.available ? (
          <p className="text-center font-bold text-[#a9b1c7]">Este plato está agotado por hoy.</p>
        ) : canOrder ? (
          <p className="text-center font-bold text-[#a9b1c7]">
            Tu pedido ya está lleno. Envíalo o pide ayuda al mesero.
          </p>
        ) : (
          <p className="text-center font-bold text-[#a9b1c7]">Pídeselo a tu mesero.</p>
        )
      }
    >
      <div className="relative">
        <CartaPhoto
          url={dish.photoUrl}
          name={dish.name}
          className="aspect-[4/3] w-full"
          muted={!dish.available}
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#111829] to-transparent" />
      </div>
      <div className="-mt-8 flex flex-col gap-4 px-5 pb-6">
        <div className="relative">
          <h2 className="text-[26px] font-extrabold leading-tight">{dish.name}</h2>
          <p className="mt-1 text-xl font-extrabold text-brand-300">
            {formatCents(dish.priceCents)}
          </p>
        </div>
        {dish.description && <p className="leading-relaxed text-[#c6cbe0]">{dish.description}</p>}
        {orderable && dish.quickNotes.length > 0 && (
          <div>
            <p className="mb-2 font-bold">¿Cómo lo prefieres?</p>
            <div className="flex flex-wrap gap-2">
              {dish.quickNotes.map((n) => {
                const on = chips.includes(n);
                return (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setChips((c) => (on ? c.filter((x) => x !== n) : [...c, n]))}
                    className={`flex h-10 items-center gap-1.5 rounded-full px-4 text-[15px] font-bold ring-1 ring-inset transition-colors duration-150 ${
                      on
                        ? 'bg-brand-600 text-white ring-brand-500'
                        : 'bg-white/[0.04] text-[#c6cbe0] ring-white/10'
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
          <label className="block">
            <span className="mb-2 block font-bold">Indicaciones (opcional)</span>
            <input
              value={note}
              maxLength={MAX_NOTES_LENGTH}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ej.: sin cebolla"
              className="h-12 w-full rounded-2xl bg-white/[0.06] px-4 text-base ring-1 ring-inset ring-white/10 placeholder:text-[#7d86a0] focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </label>
        )}
      </div>
    </SheetFrame>
  );
}

// ─────────────────────────── Pedido (carrito) ───────────────────────────

export function CartSheet({
  lines,
  dishById,
  total,
  pricesIncludeIva,
  serviceRateBp,
  initialName,
  onChange,
  onClose,
  onSend,
}: {
  lines: CartaLine[];
  dishById: Map<string, CartaDishDto>;
  total: number;
  pricesIncludeIva: boolean;
  serviceRateBp: number;
  initialName: string;
  onChange(fn: (ls: CartaLine[]) => CartaLine[]): void;
  onClose(): void;
  onSend(name: string): Promise<void>;
}) {
  const [name, setName] = useState(initialName);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setSending(true);
    setError(null);
    try {
      await onSend(name);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  const extras = [
    !pricesIncludeIva ? 'IVA' : null,
    serviceRateBp > 0 ? `${formatRate(serviceRateBp)} de servicio` : null,
  ].filter(Boolean);

  return (
    <SheetFrame
      title="Tu pedido"
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-3">
          {error && (
            <p role="alert" className="rounded-xl bg-red-500/15 px-3 py-2 font-bold text-red-200">
              {error}
            </p>
          )}
          <div className="flex items-baseline justify-between">
            <span className="text-[#a9b1c7]">Total</span>
            <span className="text-2xl font-extrabold">{formatCents(total)}</span>
          </div>
          {extras.length > 0 && (
            <p className="-mt-2 text-right text-sm text-[#7d86a0]">
              Al cobrar se suma {extras.join(' y ')}.
            </p>
          )}
          <button
            type="button"
            disabled={sending || lines.length === 0}
            onClick={() => void send()}
            className="flex h-14 items-center justify-center rounded-2xl bg-brand-600 text-lg font-extrabold text-white active:scale-[0.98] disabled:opacity-60"
          >
            {sending ? 'Enviando…' : 'Enviar pedido'}
          </button>
          <p className="text-center text-sm text-[#7d86a0]">
            El mesero lo confirma y pasa a la cocina.
          </p>
        </div>
      }
    >
      <ul className="flex flex-col divide-y divide-white/[0.06] px-5">
        {lines.length === 0 && (
          <li className="py-10 text-center text-[#a9b1c7]">Tu pedido está vacío.</li>
        )}
        {lines.map((l) => {
          const d = dishById.get(l.dishId);
          if (!d) return null;
          return (
            <li key={l.key} className="flex items-center gap-3 py-4">
              <CartaPhoto url={d.photoUrl} name={d.name} className="h-16 w-16 rounded-xl" />
              <div className="min-w-0 flex-1">
                <p className="font-extrabold leading-snug">{d.name}</p>
                {l.notes && <p className="truncate text-sm text-[#a9b1c7]">{l.notes}</p>}
                <p className="text-sm font-bold text-brand-300">
                  {formatCents(d.priceCents * l.quantity)}
                </p>
              </div>
              <Stepper
                value={l.quantity}
                min={0}
                max={20}
                onChange={(v) =>
                  onChange((ls) =>
                    v === 0
                      ? ls.filter((x) => x.key !== l.key)
                      : ls.map((x) => (x.key === l.key ? { ...x, quantity: v } : x)),
                  )
                }
              />
            </li>
          );
        })}
      </ul>
      {lines.length > 0 && (
        <label className="block px-5 pb-6">
          <span className="mb-2 block font-bold">¿A nombre de quién? (opcional)</span>
          <input
            value={name}
            maxLength={MAX_GUEST_NAME_LENGTH}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej.: Andrea"
            autoComplete="given-name"
            className="h-12 w-full rounded-2xl bg-white/[0.06] px-4 text-base ring-1 ring-inset ring-white/10 placeholder:text-[#7d86a0] focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </label>
      )}
    </SheetFrame>
  );
}

// ─────────────────────────── Seguimiento ───────────────────────────

const timeOf = (iso: string) =>
  new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil',
    timeStyle: 'short',
  }).format(new Date(iso));

export function OrdersSheet({
  requests,
  onClose,
}: {
  requests: CartaRequestDto[];
  onClose(): void;
}) {
  const orders = requests.filter((r) => r.kind === 'PEDIDO');
  return (
    <SheetFrame title="Mis pedidos" onClose={onClose}>
      <ul className="flex flex-col gap-4 p-5">
        {orders.length === 0 && (
          <li className="py-10 text-center text-[#a9b1c7]">Todavía no enviaste pedidos.</li>
        )}
        {orders.map((r) => {
          const stage = r.stage ?? 'RECIBIDO';
          const step = CUSTOMER_STAGE_STEPS.indexOf(stage as (typeof CUSTOMER_STAGE_STEPS)[number]);
          const failed = stage === 'RECHAZADO' || stage === 'CANCELADO';
          return (
            <li
              key={r.id}
              className="rounded-3xl bg-white/[0.04] p-4 ring-1 ring-inset ring-white/[0.06]"
            >
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-extrabold">Pedido de las {timeOf(r.createdAt)}</p>
                <p className="font-bold text-brand-300">{formatCents(r.totalCents)}</p>
              </div>
              <p className="mt-1 text-sm text-[#a9b1c7]">
                {r.items.map((i) => `${i.quantity} ${i.dishName}`).join(' · ')}
              </p>
              {failed ? (
                <p className="mt-3 rounded-xl bg-red-500/15 px-3 py-2 font-bold text-red-200">
                  {CUSTOMER_STAGE_LABELS[stage]}
                  {r.rejectReason ? `: ${r.rejectReason}` : '. Consulta con el mesero.'}
                </p>
              ) : (
                <ol className="mt-4 flex flex-col gap-0">
                  {CUSTOMER_STAGE_STEPS.map((s, i) => {
                    const done = i <= step;
                    const current = i === step;
                    return (
                      <li key={s} className="flex items-stretch gap-3">
                        <div className="flex flex-col items-center">
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                              done ? 'bg-emerald-500 text-[#06210f]' : 'bg-white/[0.08]'
                            } ${current ? 'ring-4 ring-emerald-500/25' : ''}`}
                          >
                            {done && <Check className="h-4 w-4" strokeWidth={3} aria-hidden />}
                          </span>
                          {i < CUSTOMER_STAGE_STEPS.length - 1 && (
                            <span
                              className={`w-0.5 flex-1 ${i < step ? 'bg-emerald-500' : 'bg-white/[0.08]'}`}
                            />
                          )}
                        </div>
                        <span
                          className={`pb-4 ${
                            current ? 'font-extrabold' : done ? 'text-[#c6cbe0]' : 'text-[#5d6683]'
                          }`}
                        >
                          {CUSTOMER_STAGE_LABELS[s]}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </li>
          );
        })}
      </ul>
    </SheetFrame>
  );
}
