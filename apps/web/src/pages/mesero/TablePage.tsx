import { ArrowLeft, Check, Hourglass, Pencil, RotateCcw, UserRound } from 'lucide-react';
import {
  plural,
  formatCents,
  MAX_GUEST_NAME_LENGTH,
  normalizeGuestName,
  type OrderDto,
  type OrderItemDto,
  SocketEvents,
  type TableOverviewDto,
} from '@dogui/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { ItemStatusBadge } from '@/components/orderUi';
import { ErrorText, Field, Modal, TextInput } from '@/components/ui';
import { errorMessage, useAction } from '@/hooks/useApi';
import { useCachedGet } from '@/hooks/useCachedGet';
import { useTableInfo } from '@/hooks/useTableInfo';
import { useLiveReload } from '@/hooks/useLiveReload';
import { formatElapsed, useNow } from '@/hooks/useNow';
import { apiFetch, isNetworkError } from '@/lib/api';
import { isOnline, useOnline } from '@/lib/network';
import { formatTime } from '@/lib/orderLabels';
import { addLines, loadCart, saveCart } from '@/lib/cart';
import { enqueue, useOutbox } from '@/offline/outbox';
import { type OutboxEntry } from '@/offline/outboxTypes';
import { ic } from '@/lib/icon';

const LIVE = [SocketEvents.ORDER_UPDATED, SocketEvents.TABLES_CHANGED] as const;

export function TablePage() {
  const { tableId = '' } = useParams();
  const { me } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const now = useNow();
  const action = useAction();

  const online = useOnline();
  const { entries } = useOutbox();
  // Con copia local: sin conexión se sigue viendo el último estado conocido de la mesa.
  const tablesQ = useTableInfo(tableId);
  const orderQ = useCachedGet<OrderDto | undefined>(`/tables/${tableId}/order`, `order.${tableId}`);
  const table = tablesQ.table;
  const order = orderQ.loaded ? (orderQ.data ?? null) : undefined;
  const setOrder = orderQ.setData;
  const loadError = orderQ.error ?? tablesQ.error;
  const queued = entries.filter((e) => e.tableId === tableId);
  const queuedRounds = queued.filter((e) => e.kind === 'createOrder' || e.kind === 'addRound');
  // Último nombre puesto sin conexión (aún sin enviar): se muestra en lugar del del servidor.
  const queuedName = queued.filter((e) => e.kind === 'guestName').at(-1);
  const pendingDelivery = new Set(queued.flatMap((e) => (e.kind === 'deliver' ? e.itemIds : [])));
  const [guests, setGuests] = useState<number | null>(null);
  const [newGuestName, setNewGuestName] = useState('');
  const [naming, setNaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [cancelling, setCancelling] = useState<OrderItemDto | null>(null);
  const [reason, setReason] = useState('');
  const [moving, setMoving] = useState(false);
  const [freeTables, setFreeTables] = useState<TableOverviewDto[] | null>(null);
  const [notice, setNotice] = useState<string | null>(
    (location.state as { sent?: string } | null)?.sent ?? null,
  );

  const { reload: reloadTables } = tablesQ;
  const { reload: reloadOrder } = orderQ;
  const reload = useCallback(
    () => Promise.all([reloadTables(), reloadOrder()]),
    [reloadTables, reloadOrder],
  );
  useLiveReload(LIVE, reload);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const role = me?.user.role;
  const canCancelStarted = role === 'DUENO' || role === 'CAJERO' || role === 'SUPERVISOR';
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

  /** Entregar funciona también sin conexión: queda guardado y se envía al volver. */
  async function deliver(itemIds: string[]) {
    const ids = itemIds.filter((id) => !pendingDelivery.has(id));
    if (ids.length === 0 || !me || !order) return;
    const queueIt = () =>
      enqueue({
        kind: 'deliver',
        restaurantId: me.restaurant.id,
        userId: me.user.id,
        userName: me.user.name,
        tableId,
        tableName: table?.name ?? 'Mesa',
        itemIds: ids,
        lines: order.items
          .filter((i) => ids.includes(i.id))
          .map((i) => ({ name: i.dishName, quantity: i.quantity, notes: i.notes })),
      });
    action.setError(null);
    if (!isOnline()) {
      await queueIt();
      return;
    }
    try {
      await apiFetch('/order-items/deliver', { method: 'POST', body: { itemIds: ids } });
      await reload();
    } catch (e) {
      if (isNetworkError(e)) await queueIt();
      else action.setError(errorMessage(e));
    }
  }

  async function saveGuestName() {
    if (!order || !me) return;
    const guestName = normalizeGuestName(nameDraft);
    const queueIt = () =>
      enqueue({
        kind: 'guestName',
        restaurantId: me.restaurant.id,
        userId: me.user.id,
        userName: me.user.name,
        tableId,
        tableName: table?.name ?? 'Mesa',
        orderId: order.id,
        guestName,
        lines: [
          {
            name: guestName ? `A nombre de «${guestName}»` : 'Quitar el nombre',
            quantity: 0,
            notes: null,
          },
        ],
      });
    action.setError(null);
    if (!isOnline()) {
      await queueIt();
      setNaming(false);
      return;
    }
    try {
      setOrder(
        await apiFetch<OrderDto>(`/orders/${order.id}/guest-name`, {
          method: 'POST',
          body: { guestName },
        }),
      );
      setNaming(false);
    } catch (e) {
      if (isNetworkError(e)) {
        await queueIt();
        setNaming(false);
      } else action.setError(errorMessage(e));
    }
  }

  /** Pone en el carrito los mismos platos de una ronda y abre el pedido para revisarlo y enviarlo. */
  function repeatRound(items: OrderItemDto[]) {
    const lines = items
      .filter((i) => i.status !== 'CANCELADO')
      .map((i) => ({
        dishId: i.dishId,
        name: i.dishName,
        priceCents: i.unitPriceCents,
        quantity: i.quantity,
        notes: i.notes ?? '',
        optionIds: i.optionIds,
        options: i.options,
      }));
    saveCart(tableId, addLines(loadCart(tableId), lines));
    navigate(`/mesero/mesa/${tableId}/agregar`);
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

  // ───── Mesa abierta sin conexión: el pedido solo existe en este dispositivo ─────
  if (order === null && queuedRounds.length > 0) {
    return (
      <AppShell title={title}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 pb-32 pt-4">
          <BackLink />
          {notice && <Notice text={notice} />}
          <div className="rounded-2xl bg-slate-900 p-4">
            <p className="text-3xl font-extrabold">{table.name}</p>
            <p className="text-lg text-sky-300">Pedido guardado en este dispositivo</p>
          </div>
          <QueuedRounds entries={queuedRounds} />
        </div>
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-800 bg-slate-950/95 p-3 backdrop-blur">
          <div className="mx-auto max-w-2xl">
            <Link
              to={`/mesero/mesa/${table.id}/agregar`}
              className="btn-primary h-14 w-full text-xl"
            >
              + Agregar platos
            </Link>
          </div>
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
            <p className="text-3xl font-extrabold">{table.name}</p>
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
                  className={`${guests === n ? 'btn-selected' : 'btn-secondary'} w-14`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <Field label="A nombre de (opcional)" hint="Ej.: Sr. López, Cumpleaños Andrea">
            {(id) => (
              <TextInput
                id={id}
                value={newGuestName}
                maxLength={MAX_GUEST_NAME_LENGTH}
                autoComplete="off"
                onChange={(e) => setNewGuestName(e.target.value)}
              />
            )}
          </Field>
          <Link
            to={`/mesero/mesa/${table.id}/agregar${openParams(guests, newGuestName)}`}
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
  const needsConnection = !online ? 'Necesita conexión' : null;
  const readyCount = active.filter((i) => i.status === 'LISTO').length;

  return (
    <AppShell title={`${table.name} · #${order.number}`}>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 pb-40 pt-4">
        <BackLink />
        {notice && <Notice text={notice} />}
        <ErrorText>{action.error ?? loadError}</ErrorText>
        <OfflineNote fromCache={orderQ.fromCache} savedAt={orderQ.savedAt} />

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl bg-slate-900 p-4">
          <p className="text-xl font-bold">
            {order.status === 'POR_COBRAR' ? 'Por cobrar' : 'Ocupada'}
          </p>
          <p className="text-slate-300">
            {order.waiterName} · {formatElapsed(order.openedAt, now)}
            {order.guests ? ` · ${order.guests} personas` : ''}
          </p>
          <div className="flex w-full items-center gap-2">
            <UserRound className="h-5 w-5 shrink-0 text-slate-400" aria-hidden />
            <p className="min-w-0 flex-1 truncate text-lg">
              {(queuedName?.kind === 'guestName' ? queuedName.guestName : order.guestName) ?? (
                <span className="text-slate-400">Sin nombre</span>
              )}
              {queuedName && <span className="text-sm text-sky-300"> · por enviar</span>}
            </p>
            {order.status !== 'CERRADO' && (
              <button
                type="button"
                className="btn-secondary px-3 text-base"
                onClick={() => {
                  action.setError(null);
                  setNameDraft(
                    (queuedName?.kind === 'guestName' ? queuedName.guestName : order.guestName) ??
                      '',
                  );
                  setNaming(true);
                }}
              >
                <Pencil className="h-4 w-4" aria-hidden />
                {order.guestName || queuedName ? 'Cambiar' : 'Poner nombre'}
              </button>
            )}
          </div>
          {readyCount > 0 && (
            <div className="flex w-full items-center gap-3 rounded-xl bg-emerald-950/60 p-2 ring-1 ring-emerald-500">
              <p className="flex-1 font-bold text-emerald-300">
                {plural(readyCount, 'plato listo', 'platos listos')} para llevar a la mesa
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
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold uppercase tracking-wide text-slate-400">
                  Ronda {r.number} · {formatTime(r.sentAt)} · {r.sentByName.split(' ')[0]}
                </h2>
                {order.status !== 'CERRADO' && items.some((i) => i.status !== 'CANCELADO') && (
                  <button
                    type="button"
                    className="btn min-h-touch px-3 text-sm text-brand-400 hover:bg-slate-800"
                    onClick={() => repeatRound(items)}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden />
                    Repetir
                  </button>
                )}
              </div>
              <ul className="flex flex-col gap-2">
                {items.map((i) => (
                  <li
                    key={i.id}
                    className={`flex items-start gap-3 rounded-2xl bg-slate-900 p-3 ${i.status === 'CANCELADO' ? 'opacity-60' : ''}`}
                  >
                    <span className="w-10 shrink-0 text-center text-2xl font-extrabold">
                      {i.quantity}×
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-lg font-bold leading-tight ${i.status === 'CANCELADO' ? 'line-through' : ''}`}
                      >
                        {i.dishName}
                      </p>
                      {i.options && (
                        <p className="text-sm font-semibold text-brand-300">{i.options}</p>
                      )}
                      {i.notes && <p className="font-semibold text-amber-300">“{i.notes}”</p>}
                      <p className="text-sm text-slate-400">
                        {i.stations.length > 1 ? <StationsProgress item={i} /> : i.stationName} ·{' '}
                        {formatCents(i.unitPriceCents * i.quantity)}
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
                      {i.status === 'LISTO' && pendingDelivery.has(i.id) && (
                        <span className="text-sm font-bold text-sky-300">
                          <Check className={ic} aria-hidden /> Entregado ·{' '}
                          <Hourglass className={ic} aria-hidden /> por enviar
                        </span>
                      )}
                      {i.status === 'LISTO' && !pendingDelivery.has(i.id) && (
                        <button
                          type="button"
                          disabled={action.busy}
                          onClick={() => void deliver([i.id])}
                          className="btn min-h-touch bg-emerald-600 px-3 text-base text-white hover:bg-emerald-700"
                        >
                          Entregado
                        </button>
                      )}
                      {canCancel(i) && online && (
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

        <QueuedRounds entries={queuedRounds} />

        <div className="flex items-center justify-between rounded-2xl bg-slate-900 p-4 text-lg">
          <span className="text-slate-300">Consumo (sin servicio)</span>
          <span className="font-extrabold">{formatCents(order.totals.grossCents)}</span>
        </div>
        {needsConnection && (
          <p className="text-center text-slate-400">
            Sin conexión puedes agregar platos y marcar entregas. Pedir cuenta, mover mesa y
            cancelar necesitan conexión.
          </p>
        )}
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
                disabled={action.busy || !online}
              >
                Liberar mesa
              </button>
            ) : (
              <button
                type="button"
                className="btn-secondary"
                onClick={requestBill}
                disabled={action.busy || !online || order.status === 'POR_COBRAR'}
              >
                {order.status === 'POR_COBRAR' ? 'Cuenta pedida' : 'Pedir cuenta'}
              </button>
            )}
            <button
              type="button"
              className="btn-secondary"
              onClick={openMove}
              disabled={action.busy || !online}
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
              <span className="font-extrabold">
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
      <Modal
        open={naming}
        title="A nombre de"
        onClose={() => setNaming(false)}
        footer={
          <>
            <button type="button" className="btn-secondary flex-1" onClick={() => setNaming(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary flex-1"
              disabled={action.busy}
              onClick={() => void saveGuestName()}
            >
              Guardar
            </button>
          </>
        }
      >
        <Field label="Nombre" hint="Déjalo vacío para quitarlo.">
          {(id) => (
            <TextInput
              id={id}
              autoFocus
              value={nameDraft}
              maxLength={MAX_GUEST_NAME_LENGTH}
              autoComplete="off"
              onChange={(e) => setNameDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void saveGuestName()}
            />
          )}
        </Field>
        <ErrorText>{action.error}</ErrorText>
      </Modal>
    </AppShell>
  );
}

/** Rondas guardadas en este dispositivo que aún no llegan a cocina. */
function QueuedRounds({ entries }: { entries: OutboxEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      {entries.map((e) => {
        const failed = e.status === 'error';
        return (
          <div
            key={e.id}
            className={`flex flex-col gap-2 rounded-2xl border-2 border-dashed p-3 ${failed ? 'border-red-500 bg-red-950/40' : 'border-sky-500 bg-sky-950/30'}`}
          >
            <h2
              className={`text-sm font-extrabold uppercase tracking-wide ${failed ? 'text-red-300' : 'text-sky-300'}`}
            >
              {failed ? (
                'No se pudo enviar'
              ) : (
                <>
                  <Hourglass className={ic} aria-hidden /> Pendiente de enviar a cocina
                </>
              )}{' '}
              · {formatTime(e.createdAt)}
            </h2>
            <ul className="flex flex-col gap-1 text-lg">
              {e.lines.map((l, i) => (
                <li key={i}>
                  <span className="font-extrabold">{l.quantity}×</span> {l.name}
                  {l.notes && <span className="font-semibold text-amber-300"> “{l.notes}”</span>}
                </li>
              ))}
            </ul>
            {failed && (
              <p className="text-red-300">
                {e.error}{' '}
                <Link to="/mesero/pendientes" className="underline underline-offset-4">
                  Revisar
                </Link>
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}

function OfflineNote({ fromCache, savedAt }: { fromCache: boolean; savedAt: string | null }) {
  if (!fromCache) return null;
  return (
    <p className="rounded-xl bg-amber-500/15 px-4 py-2 font-semibold text-amber-200">
      Sin conexión: mostrando lo guardado{savedAt ? ` a las ${formatTime(savedAt)}` : ''}. Los
      estados de cocina pueden haber cambiado.
    </p>
  );
}

function BackLink() {
  return (
    <Link to="/mesero" className="btn-secondary self-start text-base">
      <ArrowLeft className={ic} aria-hidden /> Mesas
    </Link>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <p
      role="status"
      className="rounded-xl bg-emerald-600/20 px-4 py-3 font-semibold text-emerald-200"
    >
      <Check className={ic} aria-hidden /> {text}
    </p>
  );
}

/** Parámetros para abrir la mesa: personas y nombre (opcionales). */
function openParams(guests: number | null, guestName: string): string {
  const p = new URLSearchParams();
  if (guests) p.set('personas', String(guests));
  const name = normalizeGuestName(guestName);
  if (name) p.set('nombre', name);
  const q = p.toString();
  return q ? `?${q}` : '';
}

/** "Cocina ✓ · Parrilla …": en qué va cada estación de un plato compartido. */
function StationsProgress({ item }: { item: OrderItemDto }) {
  const done = item.stations.filter((s) => s.status === 'LISTO' || s.status === 'ENTREGADO').length;
  return (
    <span>
      {item.stations.map((s, idx) => {
        const ok = s.status === 'LISTO' || s.status === 'ENTREGADO';
        return (
          <span key={s.itemId}>
            {idx > 0 && ' + '}
            <span className={ok ? 'text-emerald-300' : ''}>
              {s.stationName}
              {ok && <Check className={ic} aria-label="listo" />}
            </span>
          </span>
        );
      })}
      {item.status === 'EN_PREPARACION' && done > 0 && (
        <span className="text-slate-300">
          {' '}
          ({done} de {item.stations.length} listo)
        </span>
      )}
    </span>
  );
}
