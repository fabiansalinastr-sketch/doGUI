import { type AddRoundRequest, type CreateOrderRequest, type OrderDto } from '@dogui/shared';
import { ApiError, isNetworkError } from '@/lib/api';
import { type OutboxEntry } from './outboxTypes';

/**
 * Motor de sincronización: envía la cola en orden de llegada. Lógica pura (recibe el
 * almacenamiento y la API), para poder probarla sin navegador ni servidor.
 *
 * Reglas:
 *  - Solo se envían las operaciones de la persona con sesión abierta (no se atribuyen pedidos a
 *    otra persona) y de su restaurante.
 *  - Todo es idempotente en el servidor (clientId): reenviar algo que sí llegó no lo duplica.
 *  - Sin red / servidor caído / sesión vencida → se detiene y deja todo pendiente.
 *  - Rechazo del servidor (p. ej. plato agotado) → esa operación queda en "error" con el motivo,
 *    y las que dependen de ella esperan; el resto sigue.
 *  - Mesa ocupada al abrir (otra persona la abrió mientras tanto) → los platos se agregan como
 *    ronda nueva a ese pedido, en vez de perderlos.
 */
export interface SyncStore {
  list(): Promise<OutboxEntry[]>;
  put(entry: OutboxEntry): Promise<void>;
  remove(id: string): Promise<void>;
  /** clientId del pedido creado sin conexión → id del servidor. */
  getOrderId(orderClientId: string): Promise<string | undefined>;
  setOrderId(orderClientId: string, orderId: string): Promise<void>;
}

export interface SyncApi {
  createOrder(body: CreateOrderRequest): Promise<OrderDto>;
  addRound(orderId: string, body: AddRoundRequest): Promise<OrderDto>;
  getTableOrder(tableId: string): Promise<OrderDto | null>;
  deliver(itemIds: string[]): Promise<void>;
  setGuestName(orderId: string, guestName: string | null): Promise<void>;
}

export interface SyncResult {
  sent: number;
  failed: number;
  /** Se detuvo por falta de conexión o sesión: lo pendiente se reintentará. */
  stopped: boolean;
}

class StopSync extends Error {}

/** Errores que significan "intenta más tarde", no "esto está mal". */
function isTransient(e: unknown): boolean {
  return isNetworkError(e) || (e instanceof ApiError && (e.status === 401 || e.status >= 500));
}

const isTableTaken = (e: unknown) =>
  e instanceof ApiError && e.status === 409 && /ya tiene un pedido abierto/.test(e.message);

export async function runSync(
  store: SyncStore,
  api: SyncApi,
  me: { userId: string; restaurantId: string },
): Promise<SyncResult> {
  const result: SyncResult = { sent: 0, failed: 0, stopped: false };
  const all = (await store.list()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const mine = all.filter(
    (e) => e.userId === me.userId && e.restaurantId === me.restaurantId && e.status === 'pendiente',
  );

  for (const entry of mine) {
    try {
      const done = await process(entry, all, store, api);
      if (done) {
        await store.remove(entry.id);
        result.sent += 1;
      }
    } catch (e) {
      if (e instanceof StopSync || isTransient(e)) {
        result.stopped = true;
        await store.put({ ...entry, attempts: entry.attempts + 1 });
        break;
      }
      result.failed += 1;
      const failed: OutboxEntry = {
        ...entry,
        attempts: entry.attempts + 1,
        status: 'error',
        error: e instanceof Error ? e.message : 'El servidor rechazó la operación.',
      };
      await store.put(failed);
      // Las operaciones siguientes de esta misma corrida deben ver el error (dependencias).
      all[all.findIndex((x) => x.id === entry.id)] = failed;
    }
  }
  return result;
}

/** Devuelve true si la operación quedó enviada; false si debe esperar (dependencia pendiente). */
async function process(
  entry: OutboxEntry,
  all: OutboxEntry[],
  store: SyncStore,
  api: SyncApi,
): Promise<boolean> {
  switch (entry.kind) {
    case 'createOrder': {
      try {
        const order = await api.createOrder(entry.body);
        await store.setOrderId(entry.body.clientId, order.id);
      } catch (e) {
        if (!isTableTaken(e)) throw e;
        const existing = await api.getTableOrder(entry.tableId);
        if (!existing) throw e;
        await api.addRound(existing.id, {
          clientId: entry.body.roundClientId,
          items: entry.body.items,
        });
        await store.setOrderId(entry.body.clientId, existing.id);
      }
      return true;
    }

    case 'addRound': {
      const orderId = await resolveOrderId(entry, all, store, api);
      if (orderId === null) return false;
      await api.addRound(orderId, entry.body);
      return true;
    }

    case 'guestName': {
      const orderId = await resolveOrderId(entry, all, store, api);
      if (orderId === null) return false;
      await api.setGuestName(orderId, entry.guestName);
      return true;
    }

    case 'deliver':
      // El servidor ignora lo ya entregado (otro dispositivo o un reenvío), así que es seguro.
      await api.deliver(entry.itemIds);
      return true;
  }
}

/**
 * Pedido al que va una operación: el ya existente, el creado sin conexión (si ya se envió) o el
 * abierto en la mesa. null = todavía depende de un pedido sin enviar.
 */
async function resolveOrderId(
  entry: { orderId?: string; orderClientId?: string; tableId: string },
  all: OutboxEntry[],
  store: SyncStore,
  api: SyncApi,
): Promise<string | null> {
  let orderId =
    entry.orderId ??
    (entry.orderClientId ? await store.getOrderId(entry.orderClientId) : undefined);
  if (!orderId && entry.orderClientId) {
    const parent = all.find(
      (e) => e.kind === 'createOrder' && e.body.clientId === entry.orderClientId,
    );
    if (parent?.status === 'error') {
      throw new Error('No se pudo abrir la mesa con el primer envío; revisa ese pedido primero.');
    }
    if (parent) return null; // aún no se envía el pedido del que depende
    // El pedido se envió en otra pestaña o se perdió la relación: se busca el abierto en la mesa.
    orderId = (await api.getTableOrder(entry.tableId))?.id;
  }
  if (!orderId) throw new Error('La mesa ya no tiene un pedido abierto. Revisa la mesa.');
  return orderId;
}

export { StopSync };
