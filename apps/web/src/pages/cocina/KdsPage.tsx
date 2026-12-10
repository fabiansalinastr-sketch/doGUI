import { BellRing, Check } from 'lucide-react';
import {
  type KdsChange,
  type KdsItemCancelledPayload,
  type KdsItemDto,
  type KdsStatusResponse,
  type KdsTargetStatus,
  type KdsTicketDto,
  type KdsTicketPayload,
  SocketEvents,
  type StationDto,
  UNDO_WINDOW_SECONDS,
} from '@dogui/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { ErrorText } from '@/components/ui';
import { errorMessage, useApiGet } from '@/hooks/useApi';
import { useAudioUnlocked } from '@/hooks/useAudioUnlocked';
import { useLiveReload } from '@/hooks/useLiveReload';
import { useNow } from '@/hooks/useNow';
import { useStationRoom } from '@/hooks/useStationRoom';
import { apiFetch } from '@/lib/api';
import { useSocketConnected, useSocketEvent } from '@/lib/socket';
import { playSound, unlockAudio } from '@/lib/sound';
import { AvailabilityPanel } from '../RolePages';
import { ic } from '@/lib/icon';

const STATION_KEY = 'dogui.kds.station';
const LIVE = [SocketEvents.KDS_ITEMS_UPDATED, SocketEvents.ORDER_UPDATED] as const;
/** El "deshacer" se ofrece un poco menos que la ventana del servidor, para no fallar justo al final. */
const UNDO_SHOWN_MS = (UNDO_WINDOW_SECONDS - 3) * 1000;
const NEW_HIGHLIGHT_MS = 15_000;

function readStation(): string | null {
  try {
    return localStorage.getItem(STATION_KEY);
  } catch {
    return null;
  }
}

function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  if (m >= 60) return `${Math.floor(m / 60)} h ${m % 60} min`;
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

interface UndoEntry {
  id: number;
  label: string;
  changes: KdsChange[];
  expiresAt: number;
}

export function KdsPage() {
  const stations = useApiGet<StationDto[]>('/stations');
  const [stationId, setStationId] = useState<string | null>(() => readStation());
  const [tab, setTab] = useState<'pedidos' | 'agotados'>('pedidos');

  const active = (stations.data ?? []).filter((s) => s.active);
  const station = active.find((s) => s.id === stationId) ?? null;

  function choose(id: string | null) {
    setStationId(id);
    try {
      if (id) localStorage.setItem(STATION_KEY, id);
      else localStorage.removeItem(STATION_KEY);
    } catch {
      // sin almacenamiento
    }
  }

  // Elegir estación (la elección queda guardada en este dispositivo).
  if (!station) {
    return (
      <AppShell title="Cocina">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10">
          <h2 className="text-3xl font-extrabold">¿Qué estación es esta pantalla?</h2>
          <ErrorText>{stations.error}</ErrorText>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {active.map((s) => (
              <button
                key={s.id}
                type="button"
                className="btn-secondary h-28 text-3xl"
                onClick={() => choose(s.id)}
              >
                {s.name}
              </button>
            ))}
          </div>
          {stations.data && active.length === 0 && (
            <p className="text-slate-400">No hay estaciones activas. El dueño debe crearlas.</p>
          )}
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title={`Cocina · ${station.name}`}>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 px-4 py-2">
        <button
          type="button"
          className={tab === 'pedidos' ? 'btn-selected' : 'btn-secondary'}
          onClick={() => setTab('pedidos')}
        >
          Pedidos
        </button>
        <button
          type="button"
          className={tab === 'agotados' ? 'btn-selected' : 'btn-secondary'}
          onClick={() => setTab('agotados')}
        >
          Disponibilidad
        </button>
        <div className="ml-auto flex items-center gap-2">
          <FullscreenButton />
          <button type="button" className="btn-secondary text-base" onClick={() => choose(null)}>
            Cambiar estación
          </button>
        </div>
      </div>
      {tab === 'pedidos' ? <Tickets station={station} /> : <AvailabilityPanel />}
    </AppShell>
  );
}

function Tickets({ station }: { station: StationDto }) {
  const { me } = useAuth();
  const alertMs = (me?.restaurant.kitchenAlertMinutes ?? 15) * 60_000;
  const now = useNow(1000);
  const connected = useSocketConnected();
  const audioOn = useAudioUnlocked();
  const room = useStationRoom(station.id);

  const [tickets, setTickets] = useState<KdsTicketDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [undos, setUndos] = useState<UndoEntry[]>([]);
  const fresh = useRef(new Map<string, number>());
  const undoSeq = useRef(0);

  const reload = useCallback(async () => {
    try {
      setTickets(await apiFetch<KdsTicketDto[]>(`/kds/stations/${station.id}/tickets`));
      setError(null);
    } catch (e) {
      setError(errorMessage(e, 'No se pudieron cargar los pedidos.'));
    }
  }, [station.id]);

  useEffect(() => {
    setTickets(null);
    void reload();
  }, [reload]);
  useLiveReload(LIVE, reload);

  useSocketEvent<KdsTicketPayload>(SocketEvents.KDS_TICKET_NEW, (t) => {
    if (t.stationId !== station.id) return;
    fresh.current.set(`${t.roundId}:${t.stationId}`, Date.now());
    playSound('nuevo');
    void reload();
  });
  useSocketEvent<KdsItemCancelledPayload>(SocketEvents.KDS_ITEM_CANCELLED, (c) => {
    if (c.stationId !== station.id) return;
    playSound('cancelado');
    void reload();
  });

  // Quita los "deshacer" vencidos.
  useEffect(() => {
    setUndos((u) => (u.some((x) => x.expiresAt <= now) ? u.filter((x) => x.expiresAt > now) : u));
  }, [now]);

  async function mark(ticket: KdsTicketDto, items: KdsItemDto[], to: KdsTargetStatus) {
    if (items.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    // Optimista: la tarjeta cambia al instante; luego se recarga desde el servidor.
    const ids = new Set(items.map((i) => i.id));
    setTickets(
      (ts) =>
        ts?.map((t) => ({
          ...t,
          items: t.items.map((i) => (ids.has(i.id) ? { ...i, status: to } : i)),
        })) ?? ts,
    );
    try {
      const res = await apiFetch<KdsStatusResponse>('/kds/items/status', {
        method: 'POST',
        body: { itemIds: [...ids], status: to },
      });
      const what = items.length === 1 ? items[0]!.dishName : `${items.length} platos`;
      undoSeq.current += 1;
      setUndos((u) => [
        ...u.slice(-2),
        {
          id: undoSeq.current,
          label: `${ticket.tableName}: ${what} → ${to === 'LISTO' ? 'Listo' : 'En preparación'}`,
          changes: res.changes,
          expiresAt: Date.now() + UNDO_SHOWN_MS,
        },
      ]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      void reload();
    }
  }

  async function undo(entry: UndoEntry) {
    setUndos((u) => u.filter((x) => x.id !== entry.id));
    try {
      await apiFetch('/kds/items/undo', { method: 'POST', body: { changes: entry.changes } });
    } catch (e) {
      setError(errorMessage(e));
    }
    void reload();
  }

  const ordered = useMemo(() => tickets ?? [], [tickets]);

  return (
    <div className="flex flex-1 flex-col">
      {(!connected || !room.joined || !audioOn) && (
        <div className="flex flex-wrap items-center gap-3 bg-slate-900 px-4 py-2">
          {(!connected || !room.joined) && (
            <p className="font-bold text-amber-300">
              {room.error ?? 'Reconectando… los pedidos nuevos aparecerán al volver la conexión.'}
            </p>
          )}
          {!audioOn && (
            <button
              type="button"
              className="btn-primary ml-auto"
              onClick={() => void unlockAudio()}
            >
              <BellRing className={ic} aria-hidden /> Activar sonido
            </button>
          )}
        </div>
      )}

      <div className="px-4 pt-3">
        <ErrorText>{error}</ErrorText>
      </div>

      {tickets === null ? (
        <p className="p-6 text-xl text-slate-400">Cargando pedidos…</p>
      ) : ordered.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-10 text-center">
          <p className="text-4xl font-extrabold text-slate-300">Sin pedidos pendientes</p>
          <p className="text-xl text-slate-500">
            Los nuevos pedidos de {station.name} aparecerán aquí.
          </p>
        </div>
      ) : (
        <ul className="grid flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-4 p-4">
          {ordered.map((t) => (
            <TicketCard
              key={t.key}
              ticket={t}
              now={now}
              alertMs={alertMs}
              isNew={(fresh.current.get(t.key) ?? 0) > now - NEW_HIGHLIGHT_MS}
              busy={busy}
              onMark={(items, to) => void mark(t, items, to)}
            />
          ))}
        </ul>
      )}

      {/* Deshacer (para toques accidentales) */}
      {undos.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4">
          {undos.map((u) => (
            <div
              key={u.id}
              className="pointer-events-auto flex w-full max-w-xl items-center gap-3 rounded-2xl bg-slate-100 px-4 py-2 text-slate-950 shadow-2xl"
            >
              <p className="min-w-0 flex-1 truncate text-lg font-semibold">{u.label}</p>
              <button
                type="button"
                className="btn bg-slate-900 text-slate-100"
                onClick={() => void undo(u)}
              >
                Deshacer ({Math.max(0, Math.ceil((u.expiresAt - now) / 1000))})
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function TicketCard({
  ticket,
  now,
  alertMs,
  isNew,
  busy,
  onMark,
}: {
  ticket: KdsTicketDto;
  now: number;
  alertMs: number;
  isNew: boolean;
  busy: boolean;
  onMark(items: KdsItemDto[], to: KdsTargetStatus): void;
}) {
  const elapsed = now - new Date(ticket.sentAt).getTime();
  const late = elapsed >= alertMs;
  const warning = !late && elapsed >= alertMs * 0.75;
  const pending = ticket.items.filter(
    (i) => i.status === 'PENDIENTE' || i.status === 'EN_PREPARACION',
  );

  const frame = late
    ? 'bg-red-950 ring-4 ring-red-500'
    : warning
      ? 'bg-slate-900 ring-4 ring-amber-400'
      : 'bg-slate-900 ring-2 ring-slate-700';

  return (
    <li className={`flex flex-col rounded-2xl ${frame} ${isNew ? 'animate-pulse-once' : ''}`}>
      <header className="flex items-start justify-between gap-3 border-b border-white/10 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-3xl font-extrabold leading-tight">{ticket.tableName}</p>
          {ticket.guestName && (
            <p className="truncate text-lg font-bold text-amber-200">{ticket.guestName}</p>
          )}
          <p className="text-lg text-slate-300">
            #{ticket.orderNumber} · {ticket.waiterName.split(' ')[0]}
            {ticket.roundNumber > 1 ? ` · ronda ${ticket.roundNumber}` : ''}
          </p>
        </div>
        <div className="text-right">
          <p
            className={`text-3xl font-bold tabular-nums ${late ? 'text-red-300' : warning ? 'text-amber-300' : 'text-slate-100'}`}
            aria-label="Tiempo desde que llegó el pedido"
          >
            {formatClock(elapsed)}
          </p>
          {late && (
            <p className="text-sm font-extrabold uppercase tracking-wide text-red-300">Atrasado</p>
          )}
          {isNew && !late && (
            <p className="text-sm font-extrabold uppercase tracking-wide text-brand-500">Nuevo</p>
          )}
        </div>
      </header>

      <ul className="flex flex-1 flex-col divide-y divide-white/10">
        {ticket.items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
            <span
              className={`w-12 shrink-0 text-center text-3xl font-extrabold ${i.status === 'CANCELADO' ? 'text-red-400 line-through' : ''}`}
            >
              {i.quantity}
            </span>
            {/* El nombre usa todo el ancho; los botones van en su propia fila (legible a 1–2 m). */}
            <div className="min-w-0 flex-1">
              <p
                className={`text-2xl font-bold leading-tight ${
                  i.status === 'CANCELADO'
                    ? 'text-red-300 line-through'
                    : i.status === 'LISTO'
                      ? 'text-slate-500'
                      : ''
                }`}
              >
                {i.dishName}
              </p>
              {i.options && i.status !== 'CANCELADO' && (
                <p className="mt-0.5 text-lg font-extrabold leading-snug text-sky-200">
                  {i.options}
                </p>
              )}
              {i.notes && i.status !== 'CANCELADO' && (
                <p className="mt-1 inline-block rounded-lg bg-yellow-300 px-2 py-0.5 text-lg font-extrabold text-slate-950">
                  {i.notes}
                </p>
              )}
              {i.status === 'CANCELADO' && (
                <p className="text-lg font-extrabold uppercase text-red-400">
                  Cancelado{i.cancelReason ? ` · ${i.cancelReason}` : ''}
                </p>
              )}
            </div>
            <ItemAction item={i} busy={busy} onMark={(to) => onMark([i], to)} />
          </li>
        ))}
      </ul>

      {pending.length > 1 && (
        <footer className="p-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => onMark(pending, 'LISTO')}
            className="btn h-16 w-full bg-emerald-600 text-2xl text-white hover:bg-emerald-700"
          >
            <Check className={ic} aria-hidden /> Todo listo
          </button>
        </footer>
      )}
    </li>
  );
}

function ItemAction({
  item,
  busy,
  onMark,
}: {
  item: KdsItemDto;
  busy: boolean;
  onMark(to: KdsTargetStatus): void;
}) {
  if (item.status === 'LISTO') {
    return (
      <span className="shrink-0 text-xl font-extrabold text-emerald-400">
        <Check className={ic} aria-hidden /> Listo
      </span>
    );
  }
  if (item.status === 'CANCELADO' || item.status === 'ENTREGADO') return null;
  return (
    <div className="flex w-full gap-2 pl-[60px]">
      {item.status === 'PENDIENTE' ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => onMark('EN_PREPARACION')}
          className="btn h-14 flex-1 bg-slate-100 text-xl text-slate-950 hover:bg-white"
        >
          Preparar
        </button>
      ) : (
        <span className="flex h-14 flex-1 items-center justify-center rounded-xl bg-amber-500/15 px-2 text-center text-lg font-bold leading-tight text-amber-300">
          Preparando
        </span>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => onMark('LISTO')}
        className={`btn h-14 flex-1 text-xl text-white ${item.status === 'EN_PREPARACION' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-700 hover:bg-slate-600'}`}
      >
        Listo
      </button>
    </div>
  );
}

function FullscreenButton() {
  const [full, setFull] = useState(() => Boolean(document.fullscreenElement));
  useEffect(() => {
    const on = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  if (!document.documentElement.requestFullscreen) return null;
  return (
    <button
      type="button"
      className="btn-secondary text-base"
      onClick={() =>
        void (
          full ? document.exitFullscreen() : document.documentElement.requestFullscreen()
        ).catch(() => undefined)
      }
    >
      {full ? 'Salir de pantalla completa' : 'Pantalla completa'}
    </button>
  );
}
