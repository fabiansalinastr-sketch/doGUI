import { Check, TriangleAlert } from 'lucide-react';
import {
  formatCents,
  type LiveReportDto,
  PAY_METHOD_LABELS,
  PayMethod,
  SocketEvents,
  type StationLiveDto,
} from '@dogui/shared';
import { useEffect } from 'react';
import { Delta, SegmentedBar, StatTile } from '@/components/charts';
import { ErrorText } from '@/components/ui';
import { useApiGet } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { longDay, minutes, plural, time } from './format';
import { ic } from '@/lib/icon';

const LIVE_EVENTS = [
  SocketEvents.BILL_PAID,
  SocketEvents.ORDER_UPDATED,
  SocketEvents.CASH_UPDATED,
  SocketEvents.TABLES_CHANGED,
] as const;

/** Lo que pasa hoy: se actualiza con cada cobro o cambio de pedido, y cada minuto. */
export function LiveSection() {
  const { data, error, reload } = useApiGet<LiveReportDto>('/reports/live');
  useLiveReload(LIVE_EVENTS, reload, 600);
  useEffect(() => {
    // Los minutos de espera en cocina avanzan aunque no llegue ningún evento.
    const t = window.setInterval(() => void reload(), 60_000);
    return () => window.clearInterval(t);
  }, [reload]);

  if (!data) {
    return (
      <section className="rounded-2xl bg-slate-900 p-5">
        {error ? <ErrorText>{error}</ErrorText> : <p className="text-slate-400">Cargando…</p>}
      </section>
    );
  }

  const weekday = longDay(data.date).split(',')[0];
  const paidTotal = Object.values(data.byMethod).reduce((s, v) => s + v, 0);

  return (
    <section aria-labelledby="hoy" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="hoy" className="text-xl font-bold first-letter:uppercase">
          {longDay(data.date)}
        </h2>
        <p className="flex items-center gap-2 text-sm text-slate-400">
          <span className="relative flex h-2 w-2" aria-hidden>
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--viz-good)] opacity-60 motion-reduce:animate-none" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--viz-good)]" />
          </span>
          En vivo · {time(data.generatedAt)}
        </p>
      </div>
      {error && <ErrorText>{error}</ErrorText>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="col-span-2 flex flex-col justify-between gap-2 rounded-2xl bg-slate-900 p-5">
          <p className="text-sm text-slate-400">Ventas de hoy</p>
          <p className="text-5xl font-bold tracking-tight">{formatCents(data.salesCents)}</p>
          <Delta
            current={data.salesCents}
            previous={data.lastWeek.salesCents}
            vs={`el ${weekday} pasado a esta hora`}
          />
        </div>
        <StatTile label="Pedidos cobrados" value={data.orders.toLocaleString('es-EC')}>
          <p className="text-sm text-slate-400">{plural(data.guests, 'comensal', 'comensales')}</p>
        </StatTile>
        <StatTile label="Ticket promedio" value={formatCents(data.avgTicketCents)}>
          <p className="text-sm text-slate-400">por pedido</p>
        </StatTile>
        <StatTile
          label="Mesas ocupadas"
          value={
            <>
              {data.occupiedTables}
              <span className="text-base font-medium text-slate-400"> de {data.totalTables}</span>
            </>
          }
        >
          <p className="text-sm text-slate-400">
            {data.awaitingPayment > 0
              ? `${plural(data.awaitingPayment, 'pide', 'piden')} la cuenta`
              : 'Ninguna pide la cuenta'}
          </p>
        </StatTile>
        <StatTile label="Consumo en mesas abiertas" value={formatCents(data.openAmountCents)}>
          <p className="text-sm text-slate-400">por cobrar, a precio de carta</p>
        </StatTile>
        <div className="col-span-2 flex flex-col gap-3 rounded-2xl bg-slate-900 p-4">
          <p className="text-sm text-slate-400">Cobrado hoy por forma de pago</p>
          {paidTotal > 0 ? (
            <SegmentedBar
              label="Cobrado hoy por forma de pago"
              format={formatCents}
              parts={Object.values(PayMethod).map((m) => ({
                key: m,
                name: PAY_METHOD_LABELS[m],
                value: data.byMethod[m],
              }))}
            />
          ) : (
            <p className="text-slate-400">Aún no hay cobros hoy.</p>
          )}
        </div>
      </div>

      <h3 className="mt-2 text-lg font-bold">Cocina ahora</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.stations.map((s) => (
          <StationCard key={s.stationId} s={s} alertMinutes={data.kitchenAlertMinutes} />
        ))}
      </div>
    </section>
  );
}

function StationCard({ s, alertMinutes }: { s: StationLiveDto; alertMinutes: number }) {
  const waiting = s.pending + s.preparing;
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-lg font-bold">{s.name}</p>
        {s.late > 0 ? (
          <span className="rounded-full bg-red-500/15 px-2.5 py-0.5 text-sm font-semibold text-[var(--viz-critical)]">
            <TriangleAlert className={ic} aria-hidden /> {plural(s.late, 'atrasado', 'atrasados')}
          </span>
        ) : waiting > 0 ? (
          <span className="rounded-full bg-green-500/15 px-2.5 py-0.5 text-sm font-semibold text-[var(--viz-good)]">
            <Check className={ic} aria-hidden /> A tiempo
          </span>
        ) : (
          <span className="text-sm text-slate-500">Sin pedidos</span>
        )}
      </div>
      <dl className="grid grid-cols-3 gap-2 text-center">
        {(
          [
            ['En cola', s.pending],
            ['Preparando', s.preparing],
            ['Listos', s.ready],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-xl bg-slate-950/60 py-2">
            <dd className="text-2xl font-bold tabular-nums">{value}</dd>
            <dt className="text-xs text-slate-400">{label}</dt>
          </div>
        ))}
      </dl>
      <p className="text-sm text-slate-400">
        {s.oldestMinutes !== null && (
          <>
            El más antiguo espera{' '}
            <span
              className={
                s.oldestMinutes >= alertMinutes
                  ? 'font-semibold text-[var(--viz-critical)]'
                  : 'text-slate-200'
              }
            >
              {s.oldestMinutes} min
            </span>
            {' · '}
          </>
        )}
        Promedio hoy: <span className="text-slate-200">{minutes(s.avgPrepMinutes)}</span>
        {s.preparedToday > 0 && ` (${plural(s.preparedToday, 'plato', 'platos')})`}
      </p>
    </div>
  );
}
