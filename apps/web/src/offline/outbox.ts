import { type AddRoundRequest, type CreateOrderRequest, type OrderDto } from '@dogui/shared';
import { useSyncExternalStore } from 'react';
import { apiFetch } from '@/lib/api';
import { onConnectivityChange } from '@/lib/network';
import { uuid } from '@/lib/uuid';
import { idbDelete, idbGet, idbGetAll, idbPut } from './db';
import { type OutboxEntry } from './outboxTypes';
import { runSync, type SyncApi, type SyncResult, type SyncStore } from './syncEngine';

/**
 * Cola de envío del mesero, guardada en IndexedDB (sobrevive a recargas y a cerrar la app).
 * La interfaz se suscribe con `useOutbox()`.
 */

// ───── Estado en memoria para la interfaz ─────

let entries: OutboxEntry[] = [];
let syncing = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function refresh(): Promise<void> {
  try {
    entries = (await idbGetAll<OutboxEntry>('outbox')).sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt),
    );
  } catch {
    entries = [];
  }
  emit();
}

export const idbSyncStore: SyncStore = {
  list: () => idbGetAll<OutboxEntry>('outbox'),
  put: (e) => idbPut('outbox', e),
  remove: (id) => idbDelete('outbox', id),
  getOrderId: async (clientId) =>
    (await idbGet<{ key: string; value: string }>('kv', `order:${clientId}`))?.value,
  setOrderId: (clientId, orderId) => idbPut('kv', { key: `order:${clientId}`, value: orderId }),
};

const httpApi: SyncApi = {
  createOrder: (body: CreateOrderRequest) =>
    apiFetch<OrderDto>('/orders', { method: 'POST', body }),
  addRound: (orderId: string, body: AddRoundRequest) =>
    apiFetch<OrderDto>(`/orders/${orderId}/rounds`, { method: 'POST', body }),
  getTableOrder: async (tableId: string) =>
    (await apiFetch<OrderDto | undefined>(`/tables/${tableId}/order`)) ?? null,
  deliver: async (itemIds: string[]) => {
    await apiFetch('/order-items/deliver', { method: 'POST', body: { itemIds } });
  },
  setGuestName: async (orderId: string, guestName: string | null) => {
    await apiFetch(`/orders/${orderId}/guest-name`, { method: 'POST', body: { guestName } });
  },
};

// ───── API pública ─────

type NewEntry = OutboxEntry extends infer E
  ? E extends OutboxEntry
    ? Omit<E, 'id' | 'createdAt' | 'attempts' | 'status' | 'error'> & { id?: string }
    : never
  : never;

/** Guarda una operación para enviarla cuando haya conexión. */
export async function enqueue(entry: NewEntry): Promise<OutboxEntry> {
  const full = {
    ...entry,
    id: entry.id ?? uuid(),
    createdAt: new Date().toISOString(),
    attempts: 0,
    status: 'pendiente',
  } as OutboxEntry;
  await idbPut('outbox', full);
  await refresh();
  return full;
}

export async function discard(id: string): Promise<void> {
  await idbDelete('outbox', id);
  await refresh();
}

/** Vuelve a poner en cola una operación rechazada (p. ej. tras reponer un plato agotado). */
export async function retry(id: string): Promise<void> {
  const e = entries.find((x) => x.id === id);
  if (e) await idbPut('outbox', { ...e, status: 'pendiente', error: undefined });
  await refresh();
}

let current: Promise<SyncResult> | null = null;
let me: { userId: string; restaurantId: string } | null = null;

/** Envía lo pendiente de la persona con sesión abierta. Una sola sincronización a la vez. */
export function syncNow(): Promise<SyncResult> {
  if (!me) return Promise.resolve({ sent: 0, failed: 0, stopped: true });
  const who = me;
  current ??= (async () => {
    syncing = true;
    emit();
    try {
      const run = () => runSync(idbSyncStore, httpApi, who);
      // Entre pestañas del mismo dispositivo, también una a la vez.
      return navigator.locks ? await navigator.locks.request('dogui-sync', run) : await run();
    } finally {
      syncing = false;
      current = null;
      await refresh();
    }
  })();
  return current;
}

let timer: number | undefined;
let unsubscribe: (() => void) | undefined;

/**
 * Activa la sincronización automática para esta sesión: al abrir, al volver la conexión y
 * cada 15 s mientras haya pendientes.
 */
export function startOutbox(user: { userId: string; restaurantId: string } | null): void {
  me = user;
  window.clearInterval(timer);
  unsubscribe?.();
  void refresh();
  if (!user) return;
  const kick = () => {
    if (entries.some((e) => e.status === 'pendiente' && e.userId === user.userId)) void syncNow();
  };
  unsubscribe = onConnectivityChange(kick);
  timer = window.setInterval(kick, 15_000);
  void refresh().then(kick);
}

// ───── Hooks ─────

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useOutbox(): { entries: OutboxEntry[]; syncing: boolean } {
  const list = useSyncExternalStore(subscribe, () => entries);
  const busy = useSyncExternalStore(subscribe, () => syncing);
  return { entries: list, syncing: busy };
}
