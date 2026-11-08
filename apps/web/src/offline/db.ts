/**
 * Envoltorio mínimo de IndexedDB (promesas). Dos almacenes:
 *  - `outbox`: operaciones del mesero pendientes de enviar (clave `id`).
 *  - `kv`: pares clave/valor, p. ej. qué id del servidor recibió cada pedido creado sin conexión.
 */
const DB_NAME = 'dogui';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('outbox'))
        db.createObjectStore('outbox', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => {
      dbPromise = null;
      reject(open.error);
    };
  });
  return dbPromise;
}

async function store(name: 'outbox' | 'kv', mode: IDBTransactionMode) {
  const db = await openDb();
  return db.transaction(name, mode).objectStore(name);
}

export async function idbGetAll<T>(name: 'outbox' | 'kv'): Promise<T[]> {
  return req((await store(name, 'readonly')).getAll() as IDBRequest<T[]>);
}

export async function idbGet<T>(name: 'outbox' | 'kv', key: string): Promise<T | undefined> {
  return req((await store(name, 'readonly')).get(key) as IDBRequest<T | undefined>);
}

export async function idbPut<T>(name: 'outbox' | 'kv', value: T): Promise<void> {
  await req((await store(name, 'readwrite')).put(value));
}

export async function idbDelete(name: 'outbox' | 'kv', key: string): Promise<void> {
  await req((await store(name, 'readwrite')).delete(key));
}

/** Solo para tests: cierra y olvida la conexión. */
export function resetDbForTests(): void {
  void dbPromise?.then((db) => db.close());
  dbPromise = null;
}
