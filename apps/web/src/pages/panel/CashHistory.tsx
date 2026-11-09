import { ArrowDown, ArrowUp, Check } from 'lucide-react';
import {
  type CashSessionDto,
  formatCents,
  PAY_METHOD_LABELS,
  PayMethod,
  SocketEvents,
} from '@dogui/shared';
import { ErrorText } from '@/components/ui';
import { useApiGet } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { dayTime, plural, signedCents, time } from './format';
import { ic } from '@/lib/icon';

const CASH_EVENTS = [SocketEvents.CASH_UPDATED, SocketEvents.BILL_PAID] as const;

/** Cierres de caja con su diferencia: lo primero que un dueño revisa al final del día. */
export function CashHistory() {
  const { data, error, reload } = useApiGet<CashSessionDto[]>('/cash-sessions?limite=60');
  useLiveReload(CASH_EVENTS, reload, 800);

  if (!data) {
    return error ? <ErrorText>{error}</ErrorText> : <p className="text-slate-400">Cargando…</p>;
  }
  const closed = data.filter((s) => s.status === 'CERRADA');
  const short = closed.filter((s) => (s.differenceCents ?? 0) < 0);
  const over = closed.filter((s) => (s.differenceCents ?? 0) > 0);
  const net = closed.reduce((sum, s) => sum + (s.differenceCents ?? 0), 0);

  return (
    <section aria-labelledby="cierres" className="flex flex-col gap-3">
      <h2 id="cierres" className="text-xl font-bold">
        Cierres de caja
      </h2>
      {error && <ErrorText>{error}</ErrorText>}
      {closed.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Summary label="Cierres" value={String(closed.length)} />
          <Summary label="Cuadrados" value={String(closed.length - short.length - over.length)} />
          <Summary
            label="Con faltante"
            value={String(short.length)}
            note={
              short.length
                ? signedCents(short.reduce((s, x) => s + x.differenceCents!, 0))
                : undefined
            }
          />
          <Summary
            label="Diferencia neta"
            value={signedCents(net)}
            note={over.length ? plural(over.length, 'con sobrante', 'con sobrante') : undefined}
          />
        </div>
      )}
      {data.length === 0 ? (
        <p className="rounded-2xl bg-slate-900 p-5 text-slate-400">Aún no se ha abierto la caja.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.map((s) => (
            <SessionRow key={s.id} s={s} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Summary({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl bg-slate-900 p-4">
      <p className="text-sm text-slate-400">{label}</p>
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      {note && <p className="text-sm tabular-nums text-slate-400">{note}</p>}
    </div>
  );
}

function DifferenceBadge({ cents }: { cents: number | null }) {
  if (cents === null) return null;
  if (cents === 0) {
    return (
      <span className="rounded-full bg-green-500/15 px-2.5 py-0.5 text-sm font-semibold text-[var(--viz-good)]">
        <Check className={ic} aria-hidden /> Cuadrada
      </span>
    );
  }
  const short = cents < 0;
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-sm font-semibold tabular-nums ${
        short
          ? 'bg-red-500/15 text-[var(--viz-critical)]'
          : 'bg-amber-500/15 text-[var(--viz-warning)]'
      }`}
    >
      {short ? <ArrowDown className={ic} aria-hidden /> : <ArrowUp className={ic} aria-hidden />}{' '}
      {short ? 'Faltante' : 'Sobrante'} {formatCents(Math.abs(cents))}
    </span>
  );
}

function SessionRow({ s }: { s: CashSessionDto }) {
  const open = s.status === 'ABIERTA';
  return (
    <li className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-bold">
            {dayTime(s.openedAt)}
            {s.closedAt && ` – ${time(s.closedAt)}`}
          </p>
          <p className="text-sm text-slate-400">
            Abrió {s.openedByName}
            {s.closedByName && ` · cerró ${s.closedByName}`} ·{' '}
            {plural(s.billsPaid, 'cuenta', 'cuentas')}
          </p>
        </div>
        {open ? (
          <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-sm font-semibold text-sky-300">
            <span aria-hidden className="inline-block h-2 w-2 rounded-full bg-current" /> Abierta
          </span>
        ) : (
          <DifferenceBadge cents={s.differenceCents} />
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        <Fact label="Ventas" value={formatCents(s.totalCents)} />
        {Object.values(PayMethod).map((m) => (
          <Fact key={m} label={PAY_METHOD_LABELS[m]} value={formatCents(s.totalsByMethod[m])} />
        ))}
        <Fact label="Fondo inicial" value={formatCents(s.openingCents)} />
        <Fact label="Efectivo esperado" value={formatCents(s.expectedCashCents)} />
        <Fact
          label="Efectivo contado"
          value={s.countedCashCents === null ? '—' : formatCents(s.countedCashCents)}
        />
      </dl>
      {s.notes && <p className="text-sm text-slate-300">«{s.notes}»</p>}
    </li>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2 sm:flex-col sm:justify-start">
      <dt className="text-slate-400">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
