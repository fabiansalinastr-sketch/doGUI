import { BellRing, Check, QrCode, Receipt, X } from 'lucide-react';
import { formatCents, SocketEvents, type TableRequestDto } from '@dogui/shared';
import { useState } from 'react';
import { ErrorText } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { formatElapsed, useNow } from '@/hooks/useNow';
import { apiFetch } from '@/lib/api';
import { useSocketEvent } from '@/lib/socket';
import { playSound, vibrate } from '@/lib/sound';

const LIVE = [SocketEvents.TABLE_REQUESTS_CHANGED] as const;

/**
 * Solicitudes de la carta QR: pedidos para confirmar (van a cocina al confirmarlos), llamados
 * al mesero y pedidos de cuenta. Suena cuando llega una nueva. `kinds` filtra (caja solo ve
 * las cuentas y los llamados).
 */
export function TableRequests({ kinds }: { kinds?: TableRequestDto['kind'][] }) {
  const list = useApiGet<TableRequestDto[]>('/table-requests');
  const action = useAction();
  const now = useNow();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  useLiveReload(LIVE, list.reload);
  useSocketEvent<{ kind?: string }>(SocketEvents.TABLE_REQUESTS_CHANGED, (p) => {
    if (!p.kind || (kinds && !kinds.includes(p.kind as TableRequestDto['kind']))) return;
    playSound('nuevo');
    vibrate([150, 80, 150]);
  });

  const items = (list.data ?? []).filter((r) => !kinds || kinds.includes(r.kind));
  if (items.length === 0 && !action.error) return null;

  const run = async (fn: () => Promise<unknown>) => {
    if (await action.run(fn)) {
      setRejecting(null);
      setReason('');
    }
    await list.reload();
  };
  const confirm = (id: string) =>
    run(() => apiFetch(`/table-requests/${id}/confirm`, { method: 'POST' }).then(() => true));
  const resolve = (id: string, why?: string) =>
    run(() =>
      apiFetch(`/table-requests/${id}/resolve`, {
        method: 'POST',
        body: { reason: why || undefined },
      }).then(() => true),
    );

  return (
    <section className="flex flex-col gap-2" aria-label="Solicitudes desde las mesas">
      <h2 className="flex items-center gap-2 text-lg font-extrabold text-brand-300">
        <QrCode className="h-5 w-5" aria-hidden /> Desde las mesas ({items.length})
      </h2>
      <ErrorText>{action.error}</ErrorText>
      {items.map((r) =>
        r.kind === 'PEDIDO' ? (
          <article key={r.id} className="rounded-2xl bg-slate-900 p-4 ring-2 ring-brand-600/70">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-xl font-extrabold">
                {r.tableName}
                {r.guestName ? (
                  <span className="font-bold text-slate-300"> · {r.guestName}</span>
                ) : null}
              </p>
              <p className="shrink-0 text-sm text-slate-400">
                hace {formatElapsed(r.createdAt, now)}
              </p>
            </div>
            <p className="text-sm font-bold uppercase tracking-wide text-brand-300">
              Pedido desde la carta · sin confirmar
            </p>
            <ul className="mt-2 flex flex-col gap-1">
              {r.items.map((i, idx) => (
                <li key={idx} className={i.available ? '' : 'text-red-300 line-through'}>
                  <span className="font-extrabold">{i.quantity}×</span> {i.dishName}
                  {i.options && <span className="text-brand-200"> · {i.options}</span>}
                  {i.notes && <span className="text-amber-200"> — {i.notes}</span>}
                  {!i.available && <span className="ml-1 no-underline">(agotado)</span>}
                </li>
              ))}
            </ul>
            <p className="mt-2 font-bold text-slate-200">{formatCents(r.totalCents)}</p>
            {rejecting === r.id ? (
              <div className="mt-3 flex flex-col gap-2">
                <input
                  className="h-12 rounded-xl bg-slate-800 px-3 text-base"
                  placeholder="Motivo para el cliente (opcional)"
                  maxLength={120}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-secondary flex-1"
                    onClick={() => setRejecting(null)}
                  >
                    Volver
                  </button>
                  <button
                    type="button"
                    disabled={action.busy}
                    className="btn flex-1 bg-red-700 text-white hover:bg-red-800"
                    onClick={() => void resolve(r.id, reason)}
                  >
                    Rechazar pedido
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setRejecting(r.id)}
                  aria-label={`Rechazar el pedido de ${r.tableName}`}
                >
                  <X className="h-5 w-5" aria-hidden />
                </button>
                <button
                  type="button"
                  disabled={action.busy}
                  className="btn-primary flex-1"
                  onClick={() => void confirm(r.id)}
                >
                  <Check className="h-5 w-5" aria-hidden /> Enviar a cocina
                </button>
              </div>
            )}
          </article>
        ) : (
          <article
            key={r.id}
            className="flex items-center gap-3 rounded-2xl bg-amber-500/15 p-4 ring-2 ring-amber-500/60"
          >
            {r.kind === 'MOZO' ? (
              <BellRing className="h-7 w-7 shrink-0 text-amber-300" aria-hidden />
            ) : (
              <Receipt className="h-7 w-7 shrink-0 text-amber-300" aria-hidden />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-lg font-extrabold leading-tight">
                {r.tableName} {r.kind === 'MOZO' ? 'llama al mesero' : 'pide la cuenta'}
              </p>
              <p className="text-sm text-amber-100/80">hace {formatElapsed(r.createdAt, now)}</p>
            </div>
            <button
              type="button"
              disabled={action.busy}
              className="btn bg-amber-400 text-slate-950 hover:bg-amber-300"
              onClick={() => void resolve(r.id)}
            >
              Atendido
            </button>
          </article>
        ),
      )}
    </section>
  );
}
