import { groupReadyByTable, type ReadyItemDto, SocketEvents } from '@dogui/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { errorMessage } from '@/hooks/useApi';
import { useCachedGet } from '@/hooks/useCachedGet';
import { useLiveReload } from '@/hooks/useLiveReload';
import { formatElapsed, useNow } from '@/hooks/useNow';
import { apiFetch, isNetworkError } from '@/lib/api';
import { isOnline } from '@/lib/network';
import { enqueue, useOutbox } from '@/offline/outbox';
import { ErrorText } from './ui';

const LIVE = [SocketEvents.ORDER_UPDATED, SocketEvents.WAITER_ITEM_READY] as const;

/**
 * "Listos para llevar": platos listos agrupados por mesa, con botón para marcarlos entregados.
 * Sin conexión, la entrega queda guardada en el dispositivo y se envía al volver.
 */
export function ReadyList({ onlyMine }: { onlyMine: boolean }) {
  const { me } = useAuth();
  const ready = useCachedGet<ReadyItemDto[]>('/ready-items', 'ready');
  const { entries } = useOutbox();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow();
  useLiveReload(LIVE, ready.reload);

  const queuedDelivery = new Set(entries.flatMap((e) => (e.kind === 'deliver' ? e.itemIds : [])));
  const items = (ready.data ?? []).filter(
    (i) => (!onlyMine || i.waiterId === me?.user.id) && !queuedDelivery.has(i.id),
  );
  if (items.length === 0) return null;

  async function deliver(group: ReadyItemDto[]) {
    if (!me) return;
    const ids = group.map((i) => i.id);
    const queueIt = () =>
      enqueue({
        kind: 'deliver',
        restaurantId: me.restaurant.id,
        userId: me.user.id,
        userName: me.user.name,
        tableId: group[0]!.tableId,
        tableName: group[0]!.tableName,
        itemIds: ids,
        lines: group.map((i) => ({ name: i.dishName, quantity: i.quantity, notes: i.notes })),
      });
    setBusy(true);
    setError(null);
    try {
      if (!isOnline()) await queueIt();
      else {
        await apiFetch('/order-items/deliver', { method: 'POST', body: { itemIds: ids } });
        await ready.reload();
      }
    } catch (e) {
      if (isNetworkError(e)) await queueIt();
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-emerald-950/60 p-3 ring-2 ring-emerald-500">
      <h2 className="text-lg font-extrabold text-emerald-300">Listos para llevar</h2>
      <ErrorText>{error}</ErrorText>
      <ul className="flex flex-col gap-2">
        {groupReadyByTable(items).map((g) => (
          <li key={g.tableId} className="flex items-center gap-3 rounded-xl bg-slate-900 p-3">
            <Link to={`/mesero/mesa/${g.tableId}`} className="min-w-0 flex-1">
              <p className="text-xl font-extrabold">{g.tableName}</p>
              <p className="text-slate-200">
                {g.items.map((i) => `${i.quantity}× ${i.dishName}`).join(', ')}
              </p>
              <p className="text-sm text-slate-400">
                Esperando {formatElapsed(g.items[0]!.readyAt, now)}
              </p>
            </Link>
            <button
              type="button"
              className="btn h-14 shrink-0 bg-emerald-600 text-white hover:bg-emerald-700"
              disabled={busy}
              onClick={() => void deliver(g.items)}
            >
              Entregado
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
