/**
 * Copia local de las últimas lecturas (mesas, pedido de cada mesa, platos listos), para seguir
 * mostrando algo útil sin conexión. Es solo para leer: la fuente de verdad es el servidor.
 */
const PREFIX = 'dogui.cache';

const key = (restaurantId: string, name: string) => `${PREFIX}.${restaurantId}.${name}`;

export interface Cached<T> {
  data: T;
  /** Cuándo se obtuvo (ISO), para mostrar "datos de hace 5 min". */
  savedAt: string;
}

export function readCache<T>(restaurantId: string, name: string): Cached<T> | null {
  try {
    const raw = localStorage.getItem(key(restaurantId, name));
    return raw ? (JSON.parse(raw) as Cached<T>) : null;
  } catch {
    return null;
  }
}

export function writeCache<T>(restaurantId: string, name: string, data: T): void {
  try {
    const value: Cached<T> = { data, savedAt: new Date().toISOString() };
    localStorage.setItem(key(restaurantId, name), JSON.stringify(value));
  } catch {
    // almacenamiento lleno o bloqueado: se sigue sin copia
  }
}
