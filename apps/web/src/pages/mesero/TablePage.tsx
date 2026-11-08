import {
  formatCents,
  type OrderDto,
  type OrderItemDto,
  SocketEvents,
  type TableDto,
  type TableOverviewDto,
} from '@dogui/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { ItemStatusBadge } from '@/components/orderUi';
import { ErrorText, Field, Modal, TextInput } from '@/components/ui';
import { errorMessage, useAction } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { formatElapsed, useNow } from '@/hooks/useNow';
import { apiFetch } from '@/lib/api';
import { formatTime } from '@/lib/orderLabels';

const LIVE = [SocketEvents.ORDER_UPDATED, SocketEvents.TABLES_CHANGED] as const;

export function TablePage() {
  const { tableId = '' } = useParams();
  const { me } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const now = useNow();
  const action = useAction();

  const [table, setTable] = useState<TableDto | null>(null);
  const [order, setOrder] = useState<OrderDto | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [guests, setGuests] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState<OrderItemDto | null>(null);
  const [reason, setReason] = useState('');
  const [moving, setMoving] = useState(false);
  const [freeTables, setFreeTables] = useState<TableOverviewDto[] | null>(null);
  const [notice, setNotice] = useState<string | null>(
    (location.state as { sent?: string } | null)?.sent ?? null,
  );

  const reload = useCallback(async () => {
    try {
      const [tables, current] = await Promise.all([
        apiFetch<TableDto[]>('/tables'),
        apiFetch<OrderDto | undefined>(`/tables/${tableId}/order`),
      ]);
      setTable(tables.find((t) => t.id === tableId) ?? null);
      setOrder(current ?? null);
      setLoadError(null);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, [tableId]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useLiveReload(LIVE, reload);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const role = me?.user.role;
  const canCancelStarted = role === 'DUENO' || role === 'CAJERO';
  const canCancel = (i: OrderItemDto) =>
    i.status !== 'CANCELADO' && (i.status === 'PENDIENTE' || canCancelStarted);

  async function confirmCancel() {
    if (!cancelling) return;
    const needsReason = cancelling.status !== 'PENDIENTE';
    const updated = await action.run(() =>
      apiFetch<OrderDto>(`/order-items/${cancelling.id}/cancel`, {
        method: 'POST',
        body: needsReason || reason.trim() ? { reason: reason.trim() } : {},
      }),
    );
    if (updated) {
      setOrder(updated);
      setCancelling(null);
      setReason('');
    }
  }

  async function deliver(itemIds: string[]) {
    if (itemIds.length === 0) return;
    const ok = await action.run(() =>
      apiFetch('/order-items/deliver', { method: 'POST', body: { itemIds } }),
    );
    if (ok) await reload();
  }

  async function requestBill() {
    if (!order) return;
    const updated = await action.run(() =>
      apiFetch<OrderDto>(`/orders/${order.id}/request-bill`, { method: 'POST' }),
    );
    if (updated) {
      setOrder(updated);
      setNotice('Cuenta pedida: la mesa aparece "por cobrar" en caja.');
    }
  }

  async function closeEmpty() {
    if (!order) return;
    if (await action.run(() => apiFetch(`/orders/${order.id}/close-empty`, { method: 'POST' }))) {
      navigate('/mesero', { replace: true });
    }
  }

  async function openMove() {
    setMoving(true);
    setFreeTables(null);
    try {
      const all = await apiFetch<TableOverviewDto[]>('/tables/overview');
      setFreeTables(all.filter((t) => t.status === 'LIBRE'));
    } catch (e) {
      action.setError(errorMessage(e));
    }
  }

  async function moveTo(target: TableOverviewDto) {
    if (!order) return;
    const updated = await action.run(() =>
      apiFetch<OrderDto>(`/orders/${order.id}/move`, {
        method: 'POST',
        body: { tableId: target.id },
      }),
    );
    if (updated) {
      setMoving(false);
      navigate(`/mesero/mesa/${target.id}`, {
        replace: true,
        state: { sent: `Pedido movido de ${table?.name ?? 'la mesa'} a ${target.name}.` },
      });
    }
  }

  const title = table ? table.name : 'Mesa';
  if (order === undefined || !table) {
    return (
      <AppShell title={title}>
        <div className="p-4">
          <ErrorText>{loadError}</ErrorText>
          {!loadError && <p className="text-slate-400">Cargando…</p>}
        </div>
      </AppShell>
    );
  }

  // ───── Mesa libre ─────
  if (order === null) {
    return (
      <AppShell title={title}>
        <div className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-6">
          <BackLink />
          {notice && <Notice text={notice} />}
          <div className="rounded-2xl bg-slate-900 p-5">
            <p className="text-3xl font-black">{table.name}</p>
            <p className="text-lg text-slate-400">Libre · capacidad {table.capacity}</p>
          </div>
          <div className="flex flex-col gap-3">
            <p className="font-semibold">¿Cuántas personas? (opcional)</p>
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: Math.max(table.capacity, 2) }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setGuests(guests === n ? null : n)}
                  className={`${guests === n ? 'btn-primary' : 'btn-secondary'} w-14`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <Link
            to={`/mesero/mesa/${table.id}/agregar${guests ? `?personas=${guests}` : ''}`}
            className="btn-primary h-16 text-xl"
          >
            Tomar pedido
          </Link>
        </div>
      </AppShell>
    );
  }

  // ───── Mesa con pedido ─────
  const active = order.items.filter((i) => i.status !== 'CANCELADO');
  const readyCount = active.filter((i) => i.status === 'LISTO').length;

  return (
    <AppShell title={`${table.name} · #${order.number}`}>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 pb-40 pt-4">
        <BackLink />
        {notice && <Notice text={notice} />}
        <ErrorText>{action.error ?? loadError}</ErrorText>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl bg-slate-900 p-4">
          <p className="text-xl font-bold">
            {order.status === 'POR_COBRAR' ? 'Por cobrar' : 'Ocupada'}
          </p>
          <p className="text-slate-300">
            {order.waiterName} · {formatElapsed(order.openedAt, now)}
            {order.guests ? ` · ${order.guests} personas` : ''}
          </p>
          {readyCount > 0 && (
            <div className="flex w-full items-center gap-3 rounded-xl bg-emerald-950/60 p-2 ring-1 ring-emerald-500">
              <p className="flex-1 font-bold text-emerald-300">
                {readyCount} plato(s) listo(s) para llevar a la mesa
              </p>
              <button
                type="button"
                className="btn bg-emerald-600 text-base text-white hover:bg-emerald-700"
                disabled={action.busy}
                onClick={() =>
                  void deliver(active.filter((i) => i.status === 'LISTO').map((i) => i.id))
                }
              >
                Entregar todos
              </button>
            </div>
          )}
        </div>

        {order.rounds.map((r) => {
          const items = order.items.filter((i) => i.roundId === r.id);
          return (
            <section key={r.id} className="flex flex-col gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-400">
                Ronda {r.number} · {formatTime(r.sentAt)} · {r.sentByName.split(' ')[0]}
              </h2>
              <ul className="flex flex-col gap-2">
                {items.map((i) => (
                  <li
                    key={i.id}
                    className={`flex items-start gap-3 rounded-2xl bg-slate-900 p-3 ${i.status === 'CANCELADO' ? 'opacity-60' : ''}`}
                  >
                    <span className="w-10 shrink-0 text-center text-2xl font-black">
                      {i.quantity}×
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-lg font-bold leading-tight ${i.status === 'CANCELADO' ? 'line-through' : ''}`}
                      >
                        {i.dishName}
                      </p>
                      {i.notes && <p className="font-semibold text-amber-300">“{i.notes}”</p>}
                      <p className="text-sm text-slate-400">
                        {i.stationName} · {formatCents(i.unitPriceCents * i.quantity)}
                      </p>
                      {i.status === 'CANCELADO' && i.cancelReason && (
                        <p className="text-sm text-red-300">
                          Cancelado: {i.cancelReason}
                          {i.cancelledByName ? ` (${i.cancelledByName.split(' ')[0]})` : ''}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <ItemStatusBadge status={i.status} />
                      {i.status === 'LISTO' && (
                        <button
                          type="button"
                          disabled={action.busy}
                          onClick={() => void deliver([i.id])}
                          className="btn min-h-touch bg-emerald-600 px-3 text-base text-white hover:bg-emerald-700"
                        >
                          Entregado
                        </button>
                      )}
                      {canCancel(i) && (
                        <button
                          type="button"
                          onClick={() => {
                            action.setError(null);
                            setReason('');
                            setCancelling(i);
                          }}
                          className="btn min-h-touch px-3 text-base text-red-300 hover:bg-red-950"
                        >
                          Cancelar
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}

        <div className="flex items-center justify-between rounded-2xl bg-slate-900 p-4 text-lg">
          <span className="text-slate-300">Consumo (sin servicio)</span>
          <span className="font-black">{formatCents(order.totals.grossCents)}</span>
        </div>
      </div>

      {/* Acciones fijas abajo, al alcance del pulgar */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-800 bg-slate-950/95 p-3 backdrop-blur">
        <div className="mx-auto flex max-w-2xl flex-col gap-2">
          <Link to={`/mesero/mesa/${table.id}/agregar`} className="btn-primary h-14 text-xl">
            + Agregar platos
          </Link>
          <div className="grid grid-cols-2 gap-2">
            {active.length === 0 ? (
              <button
                type="button"
                className="btn-secondary"
                onClick={closeEmpty}
                disabled={action.busy}
              >
                Liberar mesa
              </button>
            ) : (
              <button
                type="button"
                className="btn-secondary"
                onClick={requestBill}
                disabled={action.busy || order.status === 'POR_COBRAR'}
              >
                {order.status === 'POR_COBRAR' ? 'Cuenta pedida' : 'Pedir cuenta'}
              </button>
            )}
            <button
              type="button"
              className="btn-secondary"
              onClick={openMove}
              disabled={action.busy}
            >
              Mover mesa
            </button>
          </div>
        </div>
      </div>

      {/* Cancelar ítem */}
      <Modal
        open={cancelling !== null}
        title="Cancelar plato"
        onClose={() => setCancelling(null)}
        footer={
          <>
            <button
              type="button"
              className="btn-secondary flex-1"
              onClick={() => setCancelling(null)}
            >
              Volver
            </button>
            <button
              type="button"
              className="btn flex-1 bg-red-600 text-white hover:bg-red-700"
              disabled={
                action.busy || (cancelling?.status !== 'PENDIENTE' && reason.trim().length < 3)
              }
              onClick={confirmCancel}
            >
              Cancelar plato
            </button>
          </>
        }
      >
        {cancelling && (
          <>
            <p className="text-lg">
              <span className="font-black">
                {cancelling.quantity}× {cancelling.dishName}
              </span>{' '}
              ({cancelling.stationName})
            </p>
            {cancelling.status !== 'PENDIENTE' && (
              <p className="rounded-xl bg-amber-500/10 p-3 text-amber-200">
                El plato ya está en cocina (
                {cancelling.status === 'EN_PREPARACION'
                  ? 'en preparación'
                  : cancelling.status.toLowerCase()}
                ). Indica el motivo; la estación recibirá el aviso.
              </p>
            )}
            <Field label={cancelling.status === 'PENDIENTE' ? 'Motivo (opcional)' : 'Motivo'}>
              {(id) => (
                <TextInput
                  id={id}
                  value={reason}
                  maxLength={200}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ej.: El cliente cambió de opinión"
                />
              )}
            </Field>
            <ErrorText>{action.error}</ErrorText>
          </>
        )}
      </Modal>

      {/* Mover a otra mesa */}
      <Modal open={moving} title={`Mover pedido de ${table.name}`} onClose={() => setMoving(false)}>
        {freeTables === null ? (
          <p className="text-slate-400">Buscando mesas libres…</p>
        ) : freeTables.length === 0 ? (
          <p className="text-slate-300">No hay mesas libres en este momento.</p>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {freeTables.map((t) => (
              <button
                key={t.id}
                type="button"
                className="btn-secondary h-16"
                disabled={action.busy}
                onClick={() => moveTo(t)}
              >
                {t.name}
              </button>
            ))}
          </div>
        )}
        <ErrorText>{action.error}</ErrorText>
      </Modal>
    </AppShell>
  );
}

function BackLink() {
  return (
    <Link to="/mesero" className="btn-secondary self-start text-base">
      ← Mesas
    </Link>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <p
      role="status"
      className="rounded-xl bg-emerald-600/20 px-4 py-3 font-semibold text-emerald-200"
    >
      ✓ {text}
    </p>
  );
}
