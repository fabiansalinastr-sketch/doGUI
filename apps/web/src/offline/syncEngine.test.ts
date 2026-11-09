import { type OrderDto } from '@dogui/shared';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import {
  type AddRoundEntry,
  type CreateOrderEntry,
  type DeliverEntry,
  type GuestNameEntry,
  type OutboxEntry,
} from './outboxTypes';
import { runSync, type SyncApi, type SyncStore } from './syncEngine';

vi.mock('@/auth/session', () => ({ getAccessToken: vi.fn(), refreshAccess: vi.fn() }));

const ME = { userId: 'carlos', restaurantId: 'r1' };
let t = 0;
const at = () => new Date(Date.UTC(2026, 0, 1, 12, 0, t++)).toISOString();

function memoryStore(initial: OutboxEntry[]) {
  const map = new Map(initial.map((e) => [e.id, e]));
  const orderIds = new Map<string, string>();
  const store: SyncStore = {
    list: async () => [...map.values()],
    put: async (e) => void map.set(e.id, e),
    remove: async (id) => void map.delete(id),
    getOrderId: async (c) => orderIds.get(c),
    setOrderId: async (c, id) => void orderIds.set(c, id),
  };
  return { store, map, orderIds };
}

const base = (id: string, over: Partial<OutboxEntry> = {}) => ({
  id,
  restaurantId: 'r1',
  userId: 'carlos',
  userName: 'Carlos',
  tableId: 'mesa1',
  tableName: 'Mesa 1',
  createdAt: at(),
  attempts: 0,
  status: 'pendiente' as const,
  lines: [],
  ...over,
});

const create = (id: string, over: Partial<CreateOrderEntry> = {}): CreateOrderEntry => ({
  ...base(id),
  kind: 'createOrder',
  body: { clientId: `order-${id}`, roundClientId: id, tableId: 'mesa1', items: [] },
  ...over,
});

const round = (id: string, over: Partial<AddRoundEntry> = {}): AddRoundEntry => ({
  ...base(id),
  kind: 'addRound',
  body: { clientId: id, items: [] },
  ...over,
});

const deliver = (id: string): DeliverEntry => ({ ...base(id), kind: 'deliver', itemIds: ['i1'] });

const order = (id: string) => ({ id }) as OrderDto;

function api(over: Partial<SyncApi> = {}) {
  return {
    createOrder: vi.fn(async () => order('srv-1')),
    addRound: vi.fn(async (id: string) => order(id)),
    getTableOrder: vi.fn(async () => null),
    deliver: vi.fn(async () => undefined),
    setGuestName: vi.fn(async () => undefined),
    ...over,
  } satisfies SyncApi;
}

describe('sincronización de la cola sin conexión', () => {
  it('envía en orden y vacía la cola', async () => {
    const { store, map } = memoryStore([create('a'), deliver('b')]);
    const a = api();
    const r = await runSync(store, a, ME);
    expect(r).toEqual({ sent: 2, failed: 0, stopped: false });
    expect(map.size).toBe(0);
    expect(vi.mocked(a.createOrder).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(a.deliver).mock.invocationCallOrder[0]!,
    );
  });

  it('una ronda de un pedido creado sin conexión usa el id que dio el servidor', async () => {
    const { store } = memoryStore([create('a'), round('b', { orderClientId: 'order-a' })]);
    const a = api();
    await runSync(store, a, ME);
    expect(a.addRound).toHaveBeenCalledWith('srv-1', { clientId: 'b', items: [] });
  });

  it('sin red se detiene y deja todo pendiente para reintentar', async () => {
    const { store, map } = memoryStore([create('a'), deliver('b')]);
    const a = api({ createOrder: vi.fn(async () => Promise.reject(new ApiError(0, 'sin red'))) });
    const r = await runSync(store, a, ME);
    expect(r.stopped).toBe(true);
    expect(a.deliver).not.toHaveBeenCalled();
    expect([...map.values()].map((e) => [e.id, e.status, e.attempts])).toEqual([
      ['a', 'pendiente', 1],
      ['b', 'pendiente', 0],
    ]);
  });

  it('servidor caído (502) o sesión vencida (401) también se reintenta después', async () => {
    for (const status of [401, 502, 503]) {
      const { store, map } = memoryStore([create('a')]);
      await runSync(
        store,
        api({ createOrder: vi.fn(async () => Promise.reject(new ApiError(status, 'x'))) }),
        ME,
      );
      expect(map.get('a')!.status).toBe('pendiente');
    }
  });

  it('un rechazo del servidor marca error con el motivo y bloquea solo lo que depende de él', async () => {
    const { store, map } = memoryStore([
      create('a'),
      round('b', { orderClientId: 'order-a' }),
      deliver('c'),
    ]);
    const a = api({
      createOrder: vi.fn(async () =>
        Promise.reject(new ApiError(409, 'Agotado: Ceviche. Quítalo del pedido.')),
      ),
    });
    const r = await runSync(store, a, ME);
    expect(map.get('a')).toMatchObject({
      status: 'error',
      error: 'Agotado: Ceviche. Quítalo del pedido.',
    });
    expect(map.get('b')).toMatchObject({ status: 'error' });
    expect(map.has('c')).toBe(false); // la entrega, independiente, sí se envió
    expect(r).toMatchObject({ sent: 1, failed: 2 });
  });

  it('mesa ocupada por otro mientras tanto: los platos se agregan como ronda a ese pedido', async () => {
    const { store, map, orderIds } = memoryStore([
      create('a'),
      round('b', { orderClientId: 'order-a' }),
    ]);
    const a = api({
      createOrder: vi.fn(async () =>
        Promise.reject(
          new ApiError(409, 'Mesa 1 ya tiene un pedido abierto. Actualiza la pantalla.'),
        ),
      ),
      getTableOrder: vi.fn(async () => order('srv-ana')),
    });
    await runSync(store, a, ME);
    expect(a.addRound).toHaveBeenNthCalledWith(1, 'srv-ana', { clientId: 'a', items: [] });
    expect(a.addRound).toHaveBeenNthCalledWith(2, 'srv-ana', { clientId: 'b', items: [] });
    expect(orderIds.get('order-a')).toBe('srv-ana');
    expect(map.size).toBe(0);
  });

  it('solo envía lo de la persona con sesión abierta (no atribuye pedidos a otra)', async () => {
    const { store, map } = memoryStore([create('a', { userId: 'ana' }), deliver('b')]);
    const a = api();
    await runSync(store, a, ME);
    expect(a.createOrder).not.toHaveBeenCalled();
    expect([...map.keys()]).toEqual(['a']);
  });

  it('lo marcado con error no se reintenta solo', async () => {
    const { store } = memoryStore([create('a', { status: 'error', error: 'x' })]);
    const a = api();
    expect(await runSync(store, a, ME)).toEqual({ sent: 0, failed: 0, stopped: false });
    expect(a.createOrder).not.toHaveBeenCalled();
  });
});

describe('nombre de la mesa sin conexión', () => {
  it('espera al pedido creado sin conexión y luego pone el nombre', async () => {
    const opened = create('a'); // primero se abre la mesa, luego se pone el nombre
    const name: GuestNameEntry = {
      ...base('n'),
      kind: 'guestName',
      orderClientId: 'order-a',
      guestName: 'Sr. López',
    };
    const { store, map } = memoryStore([opened, name]);
    const a = api();
    const r = await runSync(store, a, ME);
    expect(r).toEqual({ sent: 2, failed: 0, stopped: false });
    expect(a.setGuestName).toHaveBeenCalledWith('srv-1', 'Sr. López');
    expect(map.size).toBe(0);
  });
});
