import {
  formatCents,
  type PaidPlan,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
  type PaymentMethod,
  PLAN_LABELS,
  planCharge,
  type PlatformRestaurantDto,
  type RegisterPaymentResponse,
  type SubscriptionDto,
  type SellerDto,
  type SubscriptionPaymentDto,
  SUBSCRIPTION_STATUS_LABELS,
  TIMEZONE,
} from '@dogui/shared';
import { CalendarClock } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { ErrorText, Field, Modal, Select, TextInput } from '@/components/ui';
import { useAction } from '@/hooks/useApi';
import { platformFetch } from './platformApi';

const dateFmt = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: TIMEZONE });
const day = (iso: string) => dateFmt.format(new Date(iso));
/** YYYY-MM-DD en Ecuador (para el campo de fecha). */
const isoDay = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(new Date(iso));

const TONE: Record<SubscriptionDto['status'], string> = {
  SIN_PLAN: 'bg-slate-800 text-slate-300',
  PRUEBA: 'bg-sky-500/15 text-sky-300',
  AL_DIA: 'bg-green-500/15 text-[var(--viz-good)]',
  POR_VENCER: 'bg-amber-500/15 text-amber-300',
  VENCIDO: 'bg-red-500/15 text-[var(--viz-critical)]',
};

/** Línea del plan en la tarjeta del negocio: plan, estado y vencimiento. */
export function SubscriptionLine({ sub }: { sub: SubscriptionDto }) {
  const left =
    sub.daysLeft === null
      ? ''
      : sub.daysLeft > 0
        ? ` (en ${sub.daysLeft} ${sub.daysLeft === 1 ? 'día' : 'días'})`
        : sub.daysLeft === 0
          ? ' (hoy)'
          : ` (hace ${-sub.daysLeft} ${sub.daysLeft === -1 ? 'día' : 'días'})`;
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      <CalendarClock className="h-4 w-4 text-slate-400" aria-hidden />
      <span className={`rounded-full px-2 py-0.5 font-semibold ${TONE[sub.status]}`}>
        {SUBSCRIPTION_STATUS_LABELS[sub.status]}
      </span>
      {sub.plan && sub.paidUntil ? (
        <span className="text-slate-300">
          {PLAN_LABELS[sub.plan]} · {sub.status === 'VENCIDO' ? 'venció' : 'vence'} el{' '}
          {day(sub.paidUntil)}
          {left}
        </span>
      ) : (
        <span className="text-slate-400">no se cobra ni se suspende solo</span>
      )}
    </p>
  );
}

/**
 * Suscripción de un negocio: registrar un pago (extiende el vencimiento y reactiva si estaba
 * suspendido por falta de pago), cambiar el vencimiento a mano y ver los pagos anteriores.
 */
export function SubscriptionModal({
  restaurant,
  sellers,
  onClose,
  onChanged,
}: {
  restaurant: PlatformRestaurantDto | null;
  sellers: SellerDto[];
  onClose(): void;
  onChanged(): Promise<void>;
}) {
  const [plan, setPlan] = useState<PaidPlan>('MENSUAL');
  const [method, setMethod] = useState<PaymentMethod>('TRANSFERENCIA');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [until, setUntil] = useState('');
  const [sellerId, setSellerId] = useState('');
  const [payments, setPayments] = useState<SubscriptionPaymentDto[] | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const action = useAction();
  const id = restaurant?.id;

  useEffect(() => {
    setPlan(restaurant?.subscription.plan === 'ANUAL' ? 'ANUAL' : 'MENSUAL');
    setMethod('TRANSFERENCIA');
    setReference('');
    setNote('');
    setUntil(restaurant?.subscription.paidUntil ? isoDay(restaurant.subscription.paidUntil) : '');
    setSellerId(restaurant?.seller?.id ?? '');
    setPayments(null);
    setDone(null);
    action.setError(null);
    if (id) {
      void platformFetch<SubscriptionPaymentDto[]>(`/restaurantes/${id}/pagos`).then(
        setPayments,
        () => setPayments([]),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!restaurant) return null;
  const sub = restaurant.subscription;
  const charge = planCharge(plan);

  async function pay(e: FormEvent) {
    e.preventDefault();
    const res = await action.run(() =>
      platformFetch<RegisterPaymentResponse>(`/restaurantes/${restaurant!.id}/pagos`, {
        method: 'POST',
        body: {
          plan,
          method,
          reference: reference.trim() || undefined,
          note: note.trim() || undefined,
        },
      }),
    );
    if (!res) return;
    setPayments((p) => [res.payment, ...(p ?? [])]);
    setUntil(isoDay(res.subscription.paidUntil!));
    setReference('');
    setNote('');
    setDone(
      `Pago de ${formatCents(res.payment.totalCents)} registrado. Vence el ${day(res.subscription.paidUntil!)}.${
        res.reactivated ? ' El negocio se reactivó.' : ''
      }`,
    );
    await onChanged();
  }

  async function saveSeller() {
    const ok = await action.run(() =>
      platformFetch(`/restaurantes/${restaurant!.id}/vendedor`, {
        method: 'PUT',
        body: { sellerId: sellerId || null },
      }).then(() => true),
    );
    if (!ok) return;
    const s = sellers.find((x) => x.id === sellerId);
    setDone(s ? `Ahora está a nombre de ${s.name}.` : 'Quedó sin vendedor.');
    await onChanged();
  }

  async function saveUntil(value: string | null) {
    if (
      value === null &&
      !window.confirm(
        `¿Quitar el plan de «${restaurant!.name}»? Ya no se le cobrará ni se suspenderá solo.`,
      )
    ) {
      return;
    }
    const res = await action.run(() =>
      platformFetch<{ subscription: SubscriptionDto; reactivated: boolean }>(
        `/restaurantes/${restaurant!.id}/vencimiento`,
        { method: 'PUT', body: { paidUntil: value } },
      ),
    );
    if (!res) return;
    setDone(
      value === null
        ? 'Plan quitado.'
        : `Vencimiento cambiado al ${day(res.subscription.paidUntil!)}.${
            res.reactivated ? ' El negocio se reactivó.' : ''
          }`,
    );
    await onChanged();
  }

  return (
    <Modal open title={`Suscripción de «${restaurant.name}»`} onClose={onClose}>
      <SubscriptionLine sub={sub} />

      <form onSubmit={pay} className="flex flex-col gap-3 rounded-xl bg-slate-950 p-4" noValidate>
        <h3 className="font-bold">Registrar pago</h3>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Plan">
          {(['MENSUAL', 'ANUAL'] as const).map((p) => {
            const c = planCharge(p);
            return (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={plan === p}
                onClick={() => setPlan(p)}
                className={`flex flex-col items-start rounded-xl p-3 text-left ring-2 ${
                  plan === p ? 'ring-brand-500' : 'ring-slate-700'
                }`}
              >
                <span className="font-bold">{PLAN_LABELS[p]}</span>
                <span className="text-sm text-slate-400">
                  {formatCents(c.baseCents)} + IVA = {formatCents(c.totalCents)}
                </span>
              </button>
            );
          })}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cómo pagó">
            {(fid) => (
              <Select
                id={fid}
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Comprobante (opcional)">
            {(fid) => (
              <TextInput
                id={fid}
                value={reference}
                maxLength={80}
                placeholder="Nº de transferencia"
                onChange={(e) => setReference(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label="Nota (opcional)">
          {(fid) => (
            <TextInput
              id={fid}
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
        <p className="text-sm text-slate-400">
          Se suma {plan === 'ANUAL' ? 'un año' : 'un mes'}{' '}
          {sub.paidUntil && sub.daysLeft !== null && sub.daysLeft > 0
            ? `desde el vencimiento actual (${day(sub.paidUntil)})`
            : 'desde hoy'}
          .
        </p>
        <button type="submit" className="btn-primary" disabled={action.busy}>
          Registrar pago de {formatCents(charge.totalCents)}
        </button>
      </form>

      <div className="flex flex-col gap-2 rounded-xl bg-slate-950 p-4">
        <h3 className="font-bold">Cambiar vencimiento</h3>
        <p className="text-sm text-slate-400">
          Para dar días de cortesía o alargar la prueba. Vence al final de ese día.
        </p>
        <div className="flex flex-wrap gap-2">
          <TextInput
            type="date"
            aria-label="Nuevo vencimiento"
            value={until}
            onChange={(e) => setUntil(e.target.value)}
            className="w-auto flex-1"
          />
          <button
            type="button"
            className="btn-secondary"
            disabled={action.busy || !until}
            onClick={() => void saveUntil(until)}
          >
            Guardar fecha
          </button>
        </div>
        {sub.plan && (
          <button
            type="button"
            className="self-start text-sm font-semibold text-red-300 hover:underline"
            disabled={action.busy}
            onClick={() => void saveUntil(null)}
          >
            Quitar plan (no cobrar ni suspender)
          </button>
        )}
      </div>

      <div className="flex flex-col gap-2 rounded-xl bg-slate-950 p-4">
        <h3 className="font-bold">Vendedor</h3>
        <p className="text-sm text-slate-400">
          Quien hizo la venta: el negocio queda a su nombre para su comisión.
        </p>
        <div className="flex flex-wrap gap-2">
          <Select
            aria-label="Vendedor"
            value={sellerId}
            onChange={(e) => setSellerId(e.target.value)}
            className="w-auto flex-1"
          >
            <option value="">Sin vendedor</option>
            {sellers
              // Los inactivos solo aparecen si ya es su vendedor.
              .filter((x) => x.active || x.id === restaurant.seller?.id)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({x.code}){x.active ? '' : ' · inactivo'}
                </option>
              ))}
          </Select>
          <button
            type="button"
            className="btn-secondary"
            disabled={action.busy || sellerId === (restaurant.seller?.id ?? '')}
            onClick={() => void saveSeller()}
          >
            Guardar vendedor
          </button>
        </div>
      </div>

      <p role="status" className="font-semibold text-[var(--viz-good)]">
        {done}
      </p>
      <ErrorText>{action.error}</ErrorText>

      <div className="flex flex-col gap-2">
        <h3 className="font-bold">Pagos</h3>
        {payments === null ? (
          <p className="text-sm text-slate-400">Cargando…</p>
        ) : payments.length === 0 ? (
          <p className="text-sm text-slate-400">Aún no hay pagos registrados.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-slate-800 text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-x-3 py-2">
                <span>
                  <b>{formatCents(p.totalCents)}</b> · {PLAN_LABELS[p.plan]} ·{' '}
                  {PAYMENT_METHOD_LABELS[p.method]}
                  {p.reference && ` · ${p.reference}`}
                  {p.commissionCents > 0 && (
                    <span className="text-slate-400">
                      {' '}
                      · comisión {formatCents(p.commissionCents)}
                    </span>
                  )}
                </span>
                <span className="text-slate-400">
                  {day(p.createdAt)} · cubre {day(p.periodStart)} – {day(p.periodEnd)}
                </span>
                {p.note && <span className="w-full text-slate-400">{p.note}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
