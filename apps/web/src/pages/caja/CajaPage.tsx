import {
  type CashSessionDto,
  formatCents,
  PAY_METHOD_LABELS,
  SocketEvents,
  type TableOverviewDto,
} from '@dogui/shared';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { ErrorText } from '@/components/ui';
import { TableRequests } from '@/components/TableRequests';
import { useApiGet } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { formatElapsed, useNow } from '@/hooks/useNow';
import { formatTime } from '@/lib/orderLabels';

const LIVE = [
  SocketEvents.ORDER_UPDATED,
  SocketEvents.CASH_UPDATED,
  SocketEvents.BILL_PAID,
] as const;

/** Estado de la caja: abierta (con totales) o cerrada (con botón para abrir). */
export function CashBar({ session }: { session: CashSessionDto | null | undefined }) {
  if (session === undefined) return <p className="text-slate-400">Cargando caja…</p>;
  if (session === null) {
    return (
      <section className="flex flex-wrap items-center gap-3 rounded-2xl bg-red-950/60 p-4 ring-2 ring-red-600">
        <p className="flex-1 text-xl font-extrabold text-red-200">
          Caja cerrada: no se puede cobrar.
        </p>
        <Link to="/caja/apertura" className="btn-primary h-14 text-xl">
          Abrir caja
        </Link>
      </section>
    );
  }
  return (
    <section className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl bg-slate-900 p-4">
      <div>
        <p className="flex items-center gap-2 text-sm font-medium text-emerald-300">
          <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden />
          Caja abierta
        </p>
        <p className="text-slate-300">
          {formatTime(session.openedAt)} · {session.openedByName.split(' ')[0]} · inicial{' '}
          {formatCents(session.openingCents)}
        </p>
      </div>
      {(['EFECTIVO', 'TARJETA', 'TRANSFERENCIA'] as const).map((m) => (
        <div key={m}>
          <p className="text-sm text-slate-400">{PAY_METHOD_LABELS[m]}</p>
          <p className="text-xl font-extrabold">{formatCents(session.totalsByMethod[m])}</p>
        </div>
      ))}
      <div>
        <p className="text-sm text-slate-400">Efectivo en caja</p>
        <p className="text-xl font-extrabold text-emerald-300">
          {formatCents(session.expectedCashCents)}
        </p>
      </div>
      <div className="ml-auto flex flex-wrap gap-2">
        <Link to="/caja/comprobantes" className="btn-secondary">
          Comprobantes
        </Link>
        <Link to="/caja/cierre" className="btn-secondary">
          Cerrar caja
        </Link>
      </div>
    </section>
  );
}

/** Caja: en una tienda se vende en /tienda/vender (el cajero puede llegar aquí al entrar). */
export function CajaPage() {
  const { me } = useAuth();
  if (me?.restaurant.businessType === 'TIENDA') return <Navigate to="/tienda/vender" replace />;
  return <CajaRestaurantePage />;
}

function CajaRestaurantePage() {
  const session = useApiGet<CashSessionDto | undefined>('/cash-sessions/current');
  const tables = useApiGet<TableOverviewDto[]>('/tables/overview');
  const now = useNow();
  useLiveReload(LIVE, () => Promise.all([session.reload(), tables.reload()]));

  const toCharge = (tables.data ?? []).filter((t) => t.status === 'POR_COBRAR');
  const occupied = (tables.data ?? []).filter((t) => t.status === 'OCUPADA');
  const current = session.loading && !session.data ? undefined : (session.data ?? null);

  return (
    <AppShell title="Caja">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-4">
        <CashBar session={current} />
        <ErrorText>{session.error ?? tables.error}</ErrorText>
        <TableRequests kinds={['CUENTA']} />

        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-100">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-300" aria-hidden />
            Por cobrar <span className="font-normal text-slate-400">{toCharge.length}</span>
          </h2>
          {toCharge.length === 0 && (
            <p className="rounded-2xl bg-slate-900 p-4 text-slate-400">
              Ninguna mesa pidió la cuenta.
            </p>
          )}
          <TableList tables={toCharge} now={now} highlight />
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-100">
            <span className="h-2.5 w-2.5 rounded-full bg-sky-400" aria-hidden />
            Ocupadas <span className="font-normal text-slate-400">{occupied.length}</span>
          </h2>
          <TableList tables={occupied} now={now} />
        </section>
      </div>
    </AppShell>
  );
}

function TableList({
  tables,
  now,
  highlight,
}: {
  tables: TableOverviewDto[];
  now: number;
  highlight?: boolean;
}) {
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tables.map((t) => (
        <li key={t.id}>
          <Link
            to={`/caja/cuenta/${t.order!.id}`}
            className={`flex items-center gap-3 rounded-2xl p-4 transition active:scale-[0.98] ${
              highlight
                ? 'bg-amber-950/60 ring-1 ring-amber-300/90'
                : 'bg-slate-900 ring-1 ring-slate-700'
            }`}
          >
            <div className="min-w-0 flex-1">
              <p className="text-2xl font-extrabold">{t.name}</p>
              {t.order?.guestName && (
                <p className="truncate text-lg font-bold">{t.order.guestName}</p>
              )}
              <p className="text-sm text-slate-300">
                #{t.order!.number} · {t.order!.waiterName.split(' ')[0]} ·{' '}
                {formatElapsed(t.order!.openedAt, now)}
              </p>
            </div>
            <p className="text-xl font-extrabold">{formatCents(t.order!.totalCents)}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
