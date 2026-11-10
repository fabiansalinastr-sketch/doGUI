import { Hourglass } from 'lucide-react';
import { formatCents, SocketEvents, type TableOverviewDto } from '@dogui/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { EnableAlerts } from '@/components/EnableAlerts';
import { ReadyList } from '@/components/ReadyList';
import { TABLE_STATUS_LABELS, TABLE_STATUS_STYLES } from '@/lib/orderLabels';
import { ErrorText } from '@/components/ui';
import { useCachedGet } from '@/hooks/useCachedGet';
import { useLiveReload } from '@/hooks/useLiveReload';
import { formatElapsed, useNow } from '@/hooks/useNow';
import { formatTime } from '@/lib/orderLabels';
import { useOutbox } from '@/offline/outbox';
import { ic } from '@/lib/icon';

const LIVE = [SocketEvents.ORDER_UPDATED, SocketEvents.TABLES_CHANGED] as const;

/** Mesas del restaurante con su estado en vivo. Pensada para celular. */
export function TablesPage() {
  const { me } = useAuth();
  const tables = useCachedGet<TableOverviewDto[]>('/tables/overview', 'overview');
  const { entries } = useOutbox();
  // Mesas con envíos guardados en el dispositivo (aún no registrados en el servidor).
  const queued = new Map<string, number>();
  for (const e of entries) queued.set(e.tableId, (queued.get(e.tableId) ?? 0) + 1);
  const now = useNow();
  const [mine, setMine] = useState(false);
  useLiveReload(LIVE, tables.reload);

  const list = (tables.data ?? []).filter(
    (t) => !mine || t.status === 'LIBRE' || t.order?.waiterId === me?.user.id,
  );
  const counts = (tables.data ?? []).reduce(
    (acc, t) => ({ ...acc, [t.status]: acc[t.status] + 1 }),
    { LIBRE: 0, OCUPADA: 0, POR_COBRAR: 0 },
  );

  return (
    <AppShell title="Mesas">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-slate-300">
            <span className="font-bold text-slate-100">{counts.LIBRE}</span> libres ·{' '}
            <span className="font-bold text-sky-300">{counts.OCUPADA}</span> ocupadas ·{' '}
            <span className="font-bold text-amber-300">{counts.POR_COBRAR}</span> por cobrar
          </p>
          <button
            type="button"
            aria-pressed={mine}
            onClick={() => setMine((v) => !v)}
            className={mine ? 'btn-primary text-base' : 'btn-secondary text-base'}
          >
            {mine ? 'Mis mesas' : 'Todas'}
          </button>
          <EnableAlerts />
          <Link to="/mesero/menu" className="btn-secondary text-base">
            Menú
          </Link>
        </div>

        <ReadyList onlyMine={mine} />

        {tables.fromCache && (
          <p className="rounded-xl bg-amber-500/15 px-4 py-2 font-semibold text-amber-200">
            Sin conexión: mostrando el estado guardado
            {tables.savedAt ? ` a las ${formatTime(tables.savedAt)}` : ''}. Puede no estar al día.
          </p>
        )}
        <ErrorText>{tables.error}</ErrorText>
        {!tables.data && !tables.error && <p className="text-slate-400">Cargando mesas…</p>}

        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {list.map((t) => (
            <li key={t.id}>
              <Link
                to={`/mesero/mesa/${t.id}`}
                className={`flex min-h-[120px] flex-col justify-between rounded-2xl p-4 transition active:scale-[0.98] ${TABLE_STATUS_STYLES[t.status]}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-2xl font-extrabold leading-none">{t.name}</span>
                  {queued.has(t.id) && (
                    <span
                      className="rounded-full bg-sky-400 px-2 py-0.5 text-sm font-extrabold text-slate-950"
                      title="Envíos guardados en este dispositivo"
                    >
                      <Hourglass className={ic} aria-hidden /> {queued.get(t.id)} por enviar
                    </span>
                  )}
                  {t.order && t.order.counts.LISTO > 0 && (
                    <span
                      className="rounded-full bg-emerald-500 px-2 py-0.5 text-sm font-extrabold text-slate-950"
                      title="Platos listos para llevar"
                    >
                      {t.order.counts.LISTO} listo{t.order.counts.LISTO > 1 ? 's' : ''}
                    </span>
                  )}
                </div>
                {t.order ? (
                  <div className="text-sm">
                    {t.order.guestName && (
                      <p className="truncate text-base font-bold">{t.order.guestName}</p>
                    )}
                    <p className="font-bold">
                      {TABLE_STATUS_LABELS[t.status]} · #{t.order.number}
                    </p>
                    <p className="opacity-80">
                      {t.order.waiterName.split(' ')[0]} · {formatElapsed(t.order.openedAt, now)}
                    </p>
                    <p className="font-semibold">{formatCents(t.order.totalCents)}</p>
                  </div>
                ) : (
                  <p className="text-sm text-slate-400">
                    {queued.has(t.id)
                      ? 'Pedido guardado, por enviar'
                      : `Libre · ${t.capacity} personas`}
                  </p>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </AppShell>
  );
}
