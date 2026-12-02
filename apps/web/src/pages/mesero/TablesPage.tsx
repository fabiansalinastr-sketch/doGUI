import { Hourglass, ShoppingBag } from 'lucide-react';
import {
  formatCents,
  MAX_GUEST_NAME_LENGTH,
  SocketEvents,
  type TableOverviewDto,
  type TakeawayResponse,
} from '@dogui/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { EnableAlerts } from '@/components/EnableAlerts';
import { ReadyList } from '@/components/ReadyList';
import { TABLE_STATUS_LABELS, TABLE_STATUS_STYLES } from '@/lib/orderLabels';
import { ErrorText, Field, Modal, TextInput } from '@/components/ui';
import { TableRequests } from '@/components/TableRequests';
import { useAction } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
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
  const salon = list.filter((t) => t.kind !== 'LLEVAR');
  const takeaway = list.filter((t) => t.kind === 'LLEVAR');
  const counts = (tables.data ?? [])
    .filter((t) => t.kind !== 'LLEVAR')
    .reduce((acc, t) => ({ ...acc, [t.status]: acc[t.status] + 1 }), {
      LIBRE: 0,
      OCUPADA: 0,
      POR_COBRAR: 0,
    });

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
          <TakeawayButton />
          <Link to="/mesero/menu" className="btn-secondary text-base">
            Menú
          </Link>
        </div>

        <TableRequests />

        <ReadyList onlyMine={mine} />

        {tables.fromCache && (
          <p className="rounded-xl bg-amber-500/15 px-4 py-2 font-semibold text-amber-200">
            Sin conexión: mostrando el estado guardado
            {tables.savedAt ? ` a las ${formatTime(tables.savedAt)}` : ''}. Puede no estar al día.
          </p>
        )}
        <ErrorText>{tables.error}</ErrorText>
        {!tables.data && !tables.error && <p className="text-slate-400">Cargando mesas…</p>}

        {takeaway.length > 0 && (
          <h2 className="-mb-1 text-lg font-extrabold text-slate-300">Salón</h2>
        )}
        <TableGrid tables={salon} queued={queued} now={now} />
        {takeaway.length > 0 && (
          <>
            <h2 className="-mb-1 flex items-center gap-2 text-lg font-extrabold text-slate-300">
              <ShoppingBag className="h-5 w-5" aria-hidden /> Para llevar
            </h2>
            <TableGrid tables={takeaway} queued={queued} now={now} />
          </>
        )}
      </div>
    </AppShell>
  );
}

function TableGrid({
  tables,
  queued,
  now,
}: {
  tables: TableOverviewDto[];
  queued: Map<string, number>;
  now: number;
}) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {tables.map((t) => (
        <li key={t.id}>
          <Link
            to={`/mesero/mesa/${t.id}`}
            className={`flex min-h-[120px] flex-col justify-between rounded-2xl p-4 transition active:scale-[0.98] ${TABLE_STATUS_STYLES[t.status]}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <span className="whitespace-nowrap text-2xl font-extrabold leading-none">
                {t.name}
              </span>
              {queued.has(t.id) && (
                <span
                  className="whitespace-nowrap rounded-full bg-sky-400 px-2 py-0.5 text-sm font-bold text-slate-950"
                  title="Envíos guardados en este dispositivo"
                >
                  <Hourglass className={ic} aria-hidden /> {queued.get(t.id)} por enviar
                </span>
              )}
              {t.order && t.order.counts.LISTO > 0 && (
                <span
                  className="whitespace-nowrap rounded-full bg-emerald-400 px-2 py-0.5 text-sm font-bold text-slate-950"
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
  );
}

/** Pedido para llevar: pide un nombre y abre una mesa interna "Para llevar N". */
function TakeawayButton() {
  const navigate = useNavigate();
  const action = useAction();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');

  async function start() {
    const t = await action.run(() =>
      apiFetch<TakeawayResponse>('/tables/takeaway', { method: 'POST' }),
    );
    if (!t) return;
    const q = name.trim() ? `?nombre=${encodeURIComponent(name.trim())}` : '';
    navigate(`/mesero/mesa/${t.tableId}/agregar${q}`);
  }

  return (
    <>
      <button type="button" className="btn-secondary text-base" onClick={() => setOpen(true)}>
        <ShoppingBag className={ic} aria-hidden /> Para llevar
      </button>
      <Modal
        open={open}
        title="Pedido para llevar"
        onClose={() => setOpen(false)}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={action.busy}
              onClick={() => void start()}
            >
              Elegir platos
            </button>
          </>
        }
      >
        <Field label="¿A nombre de quién?" hint="Para llamarlo cuando esté listo.">
          {(id) => (
            <TextInput
              id={id}
              autoFocus
              maxLength={MAX_GUEST_NAME_LENGTH}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <ErrorText>{action.error}</ErrorText>
      </Modal>
    </>
  );
}
