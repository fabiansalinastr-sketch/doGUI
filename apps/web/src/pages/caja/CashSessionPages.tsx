import { ArrowLeft, Check } from 'lucide-react';
import {
  plural,
  type CashSessionDto,
  formatCents,
  PAY_METHOD_LABELS,
  parseToCents,
} from '@dogui/shared';
import { type FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { ErrorText, Field, TextArea, TextInput } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { formatTime } from '@/lib/orderLabels';
import { ic } from '@/lib/icon';

export function CashOpenPage() {
  const navigate = useNavigate();
  const { me } = useAuth();
  // En una tienda, la caja vive en «Vender».
  const cajaHome = me?.restaurant.businessType === 'TIENDA' ? '/tienda/vender' : '/caja';
  const action = useAction();
  const [amount, setAmount] = useState('50,00');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const openingCents = parseToCents(amount);
    if (openingCents === null || openingCents < 0) {
      action.setError('Escribe el monto inicial, por ejemplo 50,00.');
      return;
    }
    if (
      await action.run(() =>
        apiFetch('/cash-sessions/open', { method: 'POST', body: { openingCents } }),
      )
    ) {
      navigate(cajaHome, { replace: true });
    }
  }

  return (
    <AppShell title="Abrir caja">
      <form onSubmit={submit} className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 py-8">
        <Link to={cajaHome} className="btn-secondary self-start text-base">
          <ArrowLeft className={ic} aria-hidden /> Caja
        </Link>
        <Field
          label="Efectivo inicial en el cajón (USD)"
          hint="El sencillo con el que empieza el turno."
        >
          {(id) => (
            <TextInput
              id={id}
              inputMode="decimal"
              autoFocus
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="text-3xl font-extrabold"
            />
          )}
        </Field>
        <ErrorText>{action.error}</ErrorText>
        <button type="submit" className="btn-primary h-16 text-xl" disabled={action.busy}>
          Abrir caja
        </button>
      </form>
    </AppShell>
  );
}

export function CashClosePage() {
  const navigate = useNavigate();
  const { me } = useAuth();
  // En una tienda, la caja vive en «Vender».
  const cajaHome = me?.restaurant.businessType === 'TIENDA' ? '/tienda/vender' : '/caja';
  const session = useApiGet<CashSessionDto | undefined>('/cash-sessions/current');
  const action = useAction();
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const [closed, setClosed] = useState<CashSessionDto | null>(null);

  const s = session.data;
  const countedCents = parseToCents(counted);
  const diff = s && countedCents !== null ? countedCents - s.expectedCashCents : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!s || countedCents === null) {
      action.setError('Escribe cuánto efectivo contaste, por ejemplo 128,50.');
      return;
    }
    const r = await action.run(() =>
      apiFetch<CashSessionDto>(`/cash-sessions/${s.id}/close`, {
        method: 'POST',
        body: { countedCashCents: countedCents, notes: notes.trim() || undefined },
      }),
    );
    if (r) setClosed(r);
  }

  if (closed) {
    return (
      <AppShell title="Caja cerrada">
        <div className="mx-auto flex w-full max-w-lg flex-col gap-5 px-4 py-8">
          <p className="rounded-2xl bg-emerald-950/60 p-5 text-2xl font-extrabold text-emerald-300 ring-2 ring-emerald-500">
            <Check className={ic} aria-hidden /> Caja cerrada
          </p>
          <Summary s={closed} />
          <button
            type="button"
            className="btn-primary"
            onClick={() => navigate(cajaHome, { replace: true })}
          >
            Volver a caja
          </button>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Cerrar caja">
      <form onSubmit={submit} className="mx-auto flex w-full max-w-lg flex-col gap-5 px-4 py-6">
        <Link to={cajaHome} className="btn-secondary self-start text-base">
          <ArrowLeft className={ic} aria-hidden /> Caja
        </Link>
        <ErrorText>{session.error}</ErrorText>
        {session.data === undefined && !session.loading && (
          <p className="rounded-2xl bg-slate-900 p-5 text-slate-300">No hay una caja abierta.</p>
        )}
        {s && (
          <>
            <Summary s={s} />
            {s.billsOpen > 0 && (
              <p className="rounded-xl bg-amber-500/15 p-3 font-semibold text-amber-200">
                {s.billsOpen === 1
                  ? 'Hay 1 cuenta generada sin cobrar: cóbrala antes de cerrar.'
                  : `Hay ${s.billsOpen} cuentas generadas sin cobrar: cóbralas antes de cerrar.`}
              </p>
            )}
            {s.driversPending.length > 0 && (
              <div className="rounded-xl bg-amber-500/15 p-3 text-amber-100">
                <p className="font-semibold">
                  Los repartidores cobraron pedidos que aún no se registran en caja. Pídeles el
                  dinero y cobra cada pedido antes de cerrar:
                </p>
                <ul className="mt-1 list-disc pl-6">
                  {s.driversPending.map((d) => (
                    <li key={d.driverName}>
                      {d.driverName}: {formatCents(d.totalCents)} ({d.orders} pedido
                      {d.orders === 1 ? '' : 's'})
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Field label="Efectivo contado en el cajón (USD)">
              {(id) => (
                <TextInput
                  id={id}
                  inputMode="decimal"
                  autoFocus
                  value={counted}
                  onChange={(e) => setCounted(e.target.value)}
                  className="text-3xl font-extrabold"
                />
              )}
            </Field>
            {diff !== null && (
              <p
                className={`rounded-xl p-4 text-xl font-extrabold ${
                  diff === 0
                    ? 'bg-emerald-950/60 text-emerald-300'
                    : diff < 0
                      ? 'bg-red-950/60 text-red-300'
                      : 'bg-amber-950/60 text-amber-300'
                }`}
              >
                {diff === 0 ? (
                  <>
                    <Check className={ic} aria-hidden /> Cuadra exacto
                  </>
                ) : diff < 0 ? (
                  `Faltan ${formatCents(-diff)}`
                ) : (
                  `Sobran ${formatCents(diff)}`
                )}
              </p>
            )}
            <Field
              label={
                diff ? 'Observación (obligatoria si hay diferencia)' : 'Observación (opcional)'
              }
            >
              {(id) => (
                <TextArea
                  id={id}
                  value={notes}
                  maxLength={300}
                  onChange={(e) => setNotes(e.target.value)}
                />
              )}
            </Field>
            <ErrorText>{action.error}</ErrorText>
            <button
              type="submit"
              className="btn-primary h-16 text-xl"
              disabled={
                action.busy ||
                countedCents === null ||
                (diff !== 0 && !notes.trim()) ||
                s.billsOpen > 0
              }
            >
              Cerrar caja
            </button>
          </>
        )}
      </form>
    </AppShell>
  );
}

function Summary({ s }: { s: CashSessionDto }) {
  // En una tienda se habla de ventas y anulaciones; en un restaurante, de cuentas y notas de crédito.
  const store = useAuth().me?.restaurant.businessType === 'TIENDA';
  const row = (label: string, value: string, strong?: boolean) => (
    <div
      className={`flex justify-between gap-4 py-1 ${strong ? 'text-xl font-extrabold' : 'text-lg'}`}
    >
      <span className={strong ? '' : 'text-slate-300'}>{label}</span>
      <span>{value}</span>
    </div>
  );
  return (
    <section className="rounded-2xl bg-slate-900 p-5">
      <p className="mb-2 text-slate-400">
        Abierta a las {formatTime(s.openedAt)} por {s.openedByName}
        {s.closedAt ? ` · cerrada a las ${formatTime(s.closedAt)}` : ''} ·{' '}
        {store
          ? plural(s.billsPaid, 'venta', 'ventas')
          : plural(s.billsPaid, 'cuenta cobrada', 'cuentas cobradas')}
      </p>
      {(['EFECTIVO', 'TARJETA', 'TRANSFERENCIA'] as const).map((m) =>
        row(PAY_METHOD_LABELS[m], formatCents(s.totalsByMethod[m])),
      )}
      {s.creditNotesCount > 0 &&
        row(
          store
            ? `Ya restado: devuelto en ${plural(s.creditNotesCount, 'anulación', 'anulaciones')}`
            : `Ya restado: devuelto en ${plural(s.creditNotesCount, 'nota de crédito', 'notas de crédito')}`,
          formatCents(-s.refundsCents),
        )}
      {row('Total cobrado', formatCents(s.totalCents), true)}
      <hr className="my-3 border-slate-700" />
      {row('Efectivo inicial', formatCents(s.openingCents))}
      {row(
        s.creditNotesCount > 0 ? '+ Efectivo (menos devoluciones)' : '+ Cobrado en efectivo',
        formatCents(s.totalsByMethod.EFECTIVO),
      )}
      {row('Efectivo esperado', formatCents(s.expectedCashCents), true)}
      {s.countedCashCents !== null &&
        row('Efectivo contado', formatCents(s.countedCashCents), true)}
      {s.differenceCents !== null &&
        row(
          'Diferencia',
          `${s.differenceCents > 0 ? '+' : ''}${formatCents(s.differenceCents)}`,
          true,
        )}
      {s.notes && <p className="mt-2 text-slate-300">Observación: {s.notes}</p>}
    </section>
  );
}
