import { Check, Minus, Plus, Trash2, X } from 'lucide-react';
import {
  type CartaDishDto,
  type CartaRequestDto,
  CUSTOMER_STAGE_LABELS,
  CUSTOMER_STAGE_STEPS,
  formatCents,
  formatRate,
  MAX_GUEST_NAME_LENGTH,
} from '@dogui/shared';
import { type ReactNode, useEffect, useState } from 'react';
import { type CartaLine } from '@/lib/carta';
import { CartaPhoto } from './CartaPhoto';

/** Panel que sube desde abajo (en celular ocupa casi toda la pantalla). */
export function SheetFrame({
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
        className="modal-panel relative flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-[28px] bg-carta-sheet text-carta-text ring-1 ring-carta-line/10"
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
          <div className="flex items-center justify-between gap-3 border-b border-carta-line/[0.06] px-5 py-4">
            <h2 className="text-xl font-extrabold">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-carta-line/[0.06]"
            >
              <X className="h-6 w-6" aria-hidden />
            </button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto overscroll-contain">{children}</div>
        {footer && (
          <div className="border-t border-carta-line/[0.06] px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function Stepper({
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
    'flex h-11 w-11 items-center justify-center rounded-full bg-carta-line/[0.08] disabled:opacity-40 active:scale-95';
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
  sendLabel = 'Enviar pedido',
  hint = 'El mesero lo confirma y pasa a la cocina.',
  askName = true,
}: {
  /** Texto del botón y la nota de abajo (la carta online lo usa para «Continuar»). */
  sendLabel?: string;
  hint?: string | null;
  /** Preguntar «¿A nombre de quién?» (la carta online lo pide en el siguiente paso). */
  askName?: boolean;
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
            <span className="text-carta-muted">Total</span>
            <span className="text-2xl font-extrabold">{formatCents(total)}</span>
          </div>
          {extras.length > 0 && (
            <p className="-mt-2 text-right text-sm text-carta-faint">
              Al cobrar se suma {extras.join(' y ')}.
            </p>
          )}
          <button
            type="button"
            disabled={sending || lines.length === 0}
            onClick={() => void send()}
            className="flex h-14 items-center justify-center rounded-2xl bg-carta-accent text-lg font-extrabold text-carta-on-accent active:scale-[0.98] disabled:opacity-60"
          >
            {sending ? 'Enviando…' : sendLabel}
          </button>
          {hint && <p className="text-center text-sm text-carta-faint">{hint}</p>}
        </div>
      }
    >
      <ul className="flex flex-col divide-y divide-carta-line/[0.06] px-5">
        {lines.length === 0 && (
          <li className="py-10 text-center text-carta-muted">Tu pedido está vacío.</li>
        )}
        {lines.map((l) => {
          const d = dishById.get(l.dishId);
          if (!d) return null;
          return (
            <li key={l.key} className="flex items-center gap-3 py-4">
              <CartaPhoto url={d.photoUrl} name={d.name} className="h-16 w-16 rounded-xl" />
              <div className="min-w-0 flex-1">
                <p className="font-extrabold leading-snug">{d.name}</p>
                {l.options && (
                  <p className="text-sm font-semibold text-carta-accent-text">{l.options}</p>
                )}
                {l.notes && <p className="truncate text-sm text-carta-muted">{l.notes}</p>}
                <p className="text-sm font-bold text-carta-accent-text">
                  {formatCents((d.priceCents + (l.extraCents ?? 0)) * l.quantity)}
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
      {askName && lines.length > 0 && (
        <label className="block px-5 pb-6">
          <span className="mb-2 block font-bold">¿A nombre de quién? (opcional)</span>
          <input
            value={name}
            maxLength={MAX_GUEST_NAME_LENGTH}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej.: Andrea"
            autoComplete="given-name"
            className="h-12 w-full rounded-2xl bg-carta-line/[0.06] px-4 text-base ring-1 ring-inset ring-carta-line/10 placeholder:text-carta-faint focus:outline-none focus:ring-2 focus:ring-carta-accent"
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
          <li className="py-10 text-center text-carta-muted">Todavía no enviaste pedidos.</li>
        )}
        {orders.map((r) => {
          const stage = r.stage ?? 'RECIBIDO';
          const step = CUSTOMER_STAGE_STEPS.indexOf(stage as (typeof CUSTOMER_STAGE_STEPS)[number]);
          const failed = stage === 'RECHAZADO' || stage === 'CANCELADO';
          return (
            <li
              key={r.id}
              className="rounded-3xl bg-carta-line/[0.04] p-4 ring-1 ring-inset ring-carta-line/[0.06]"
            >
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-extrabold">Pedido de las {timeOf(r.createdAt)}</p>
                <p className="font-bold text-carta-accent-text">{formatCents(r.totalCents)}</p>
              </div>
              <p className="mt-1 text-sm text-carta-muted">
                {r.items
                  .map((i) => `${i.quantity} ${i.dishName}${i.options ? ` (${i.options})` : ''}`)
                  .join(' · ')}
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
                              done ? 'bg-emerald-500 text-[#06210f]' : 'bg-carta-line/[0.08]'
                            } ${current ? 'ring-4 ring-emerald-500/25' : ''}`}
                          >
                            {done && <Check className="h-4 w-4" strokeWidth={3} aria-hidden />}
                          </span>
                          {i < CUSTOMER_STAGE_STEPS.length - 1 && (
                            <span
                              className={`w-0.5 flex-1 ${i < step ? 'bg-emerald-500' : 'bg-carta-line/[0.08]'}`}
                            />
                          )}
                        </div>
                        <span
                          className={`pb-4 ${
                            current
                              ? 'font-extrabold'
                              : done
                                ? 'text-carta-soft'
                                : 'text-carta-faint/70'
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
