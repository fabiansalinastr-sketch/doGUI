import { groupReadyByTable, type ReadyItemDto, SocketEvents } from '@dogui/shared';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { useAction, useApiGet } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { formatElapsed, useNow } from '@/hooks/useNow';
import { apiFetch } from '@/lib/api';
import { ErrorText } from './ui';

const LIVE = [SocketEvents.ORDER_UPDATED, SocketEvents.WAITER_ITEM_READY] as const;

/** "Listos para llevar": platos listos agrupados por mesa, con botón para marcarlos entregados. */
export function ReadyList({ onlyMine }: { onlyMine: boolean }) {
  const { me } = useAuth();
  const ready = useApiGet<ReadyItemDto[]>('/ready-items');
  const action = useAction();
  const now = useNow();
  useLiveReload(LIVE, ready.reload);

  const items = (ready.data ?? []).filter((i) => !onlyMine || i.waiterId === me?.user.id);
  if (items.length === 0) return null;

  async function deliver(ids: string[]) {
    if (
      await action.run(() =>
        apiFetch('/order-items/deliver', { method: 'POST', body: { itemIds: ids } }),
      )
    ) {
      await ready.reload();
    }
  }

  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-emerald-950/60 p-3 ring-2 ring-emerald-500">
      <h2 className="text-lg font-black text-emerald-300">Listos para llevar</h2>
      <ErrorText>{action.error}</ErrorText>
      <ul className="flex flex-col gap-2">
        {groupReadyByTable(items).map((g) => (
          <li key={g.tableId} className="flex items-center gap-3 rounded-xl bg-slate-900 p-3">
            <Link to={`/mesero/mesa/${g.tableId}`} className="min-w-0 flex-1">
              <p className="text-xl font-black">{g.tableName}</p>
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
              disabled={action.busy}
              onClick={() => void deliver(g.items.map((i) => i.id))}
            >
              Entregado
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
