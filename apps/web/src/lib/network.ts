import { useSyncExternalStore } from 'react';

/**
 * ¿Se puede hablar con el servidor? `navigator.onLine` solo dice si hay red; el wifi del local
 * puede estar "conectado" sin salida. Por eso cada petición a la API actualiza este estado: un
 * fallo de red lo pone en false y cualquier respuesta del servidor lo vuelve a true.
 */
let serverReachable = true;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function setServerReachable(value: boolean): void {
  if (serverReachable === value) return;
  serverReachable = value;
  emit();
}

export function isServerReachable(): boolean {
  return serverReachable;
}

/** true si hay red y el último intento llegó al servidor. */
export function isOnline(): boolean {
  return (typeof navigator === 'undefined' || navigator.onLine) && serverReachable;
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, isOnline, () => true);
}

export function onConnectivityChange(cb: () => void): () => void {
  return subscribe(cb);
}
