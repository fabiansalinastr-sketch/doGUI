import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/auth/session', () => ({ getAccessToken: vi.fn(), refreshAccess: vi.fn() }));
// La cola usa window/navigator para la sincronización automática; aquí solo se prueba el almacén.
vi.stubGlobal('window', {
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  setInterval,
  clearInterval,
});

const { discard, enqueue, idbSyncStore, retry } = await import('./outbox');

describe('cola guardada en IndexedDB', () => {
  const entry = {
    kind: 'deliver' as const,
    restaurantId: 'r1',
    userId: 'carlos',
    userName: 'Carlos',
    tableId: 'mesa1',
    tableName: 'Mesa 1',
    itemIds: ['i1'],
    lines: [{ name: 'Jugo', quantity: 2, notes: null }],
  };

  it('guarda, lista y descarta operaciones (sobreviven en IndexedDB)', async () => {
    const saved = await enqueue(entry);
    expect(saved).toMatchObject({ status: 'pendiente', attempts: 0 });
    expect((await idbSyncStore.list()).map((e) => e.id)).toContain(saved.id);
    await discard(saved.id);
    expect((await idbSyncStore.list()).map((e) => e.id)).not.toContain(saved.id);
  });

  it('reintentar devuelve una operación con error a "pendiente"', async () => {
    const saved = await enqueue(entry);
    await idbSyncStore.put({ ...saved, status: 'error', error: 'Agotado' });
    await enqueue({ ...entry, itemIds: ['otro'] }); // refresca la lista en memoria
    await retry(saved.id);
    const after = (await idbSyncStore.list()).find((e) => e.id === saved.id)!;
    expect(after).toMatchObject({ status: 'pendiente' });
    expect(after.error).toBeUndefined();
  });

  it('recuerda qué id del servidor recibió un pedido creado sin conexión', async () => {
    await idbSyncStore.setOrderId('cliente-1', 'servidor-9');
    expect(await idbSyncStore.getOrderId('cliente-1')).toBe('servidor-9');
    expect(await idbSyncStore.getOrderId('otro')).toBeUndefined();
  });
});
