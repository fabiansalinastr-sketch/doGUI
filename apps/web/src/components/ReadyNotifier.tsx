import {
  SocketEvents,
  type WaiterItemReadyPayload,
  type WaiterReadyUndonePayload,
} from '@dogui/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSocketEvent } from '@/lib/socket';
import { playSound, vibrate } from '@/lib/sound';

interface Toast extends WaiterItemReadyPayload {
  key: string;
}

/**
 * Avisos al mesero cuando cocina marca platos como listos: tarjeta en pantalla, sonido,
 * vibración y, si la app está en segundo plano y hay permiso, notificación del sistema.
 * Se monta una sola vez para meseros y dueño, así el aviso llega desde cualquier pantalla.
 */
export function ReadyNotifier() {
  const navigate = useNavigate();
  const [toasts, setToasts] = useState<Toast[]>([]);

  useSocketEvent<WaiterItemReadyPayload>(SocketEvents.WAITER_ITEM_READY, (p) => {
    setToasts((t) => [
      ...t.slice(-3),
      { ...p, key: `${p.orderId}:${p.items.map((i) => i.id).join(',')}` },
    ]);
    playSound('listo');
    vibrate([200, 100, 200]);
    const text = p.items.map((i) => `${i.quantity}× ${i.dishName}`).join(', ');
    if (
      document.visibilityState !== 'visible' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification(`${p.tableName}: listo para llevar`, { body: text, tag: p.orderId });
      } catch {
        // algunos navegadores solo permiten notificaciones desde el service worker
      }
    }
  });

  // Si cocina deshizo el "listo", se retira el aviso.
  useSocketEvent<WaiterReadyUndonePayload>(SocketEvents.WAITER_READY_UNDONE, (p) => {
    const gone = new Set(p.itemIds);
    setToasts((ts) =>
      ts
        .map((t) => ({ ...t, items: t.items.filter((i) => !gone.has(i.id)) }))
        .filter((t) => t.items.length > 0),
    );
  });

  if (toasts.length === 0) return null;
  const dismiss = (key: string) => setToasts((t) => t.filter((x) => x.key !== key));

  return (
    <div
      className="fixed inset-x-0 top-2 z-[60] flex flex-col items-center gap-2 px-3"
      role="status"
      aria-live="assertive"
    >
      {toasts.map((t) => (
        <div
          key={t.key}
          className="toast-in flex w-full max-w-lg items-center gap-3 rounded-2xl bg-emerald-500 p-3 text-slate-950 shadow-2xl"
        >
          <button
            type="button"
            className="min-w-0 flex-1 text-left"
            onClick={() => {
              dismiss(t.key);
              navigate(`/mesero/mesa/${t.tableId}`);
            }}
          >
            <p className="text-lg font-extrabold leading-tight">
              {t.tableName} · listo en {t.stationName}
            </p>
            <p className="truncate font-semibold">
              {t.items.map((i) => `${i.quantity}× ${i.dishName}`).join(', ')}
            </p>
          </button>
          <button
            type="button"
            className="btn bg-slate-950/90 text-base text-slate-100"
            onClick={() => dismiss(t.key)}
            aria-label="Cerrar aviso"
          >
            OK
          </button>
        </div>
      ))}
    </div>
  );
}
