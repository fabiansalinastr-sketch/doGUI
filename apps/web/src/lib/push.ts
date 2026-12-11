import { apiFetch } from './api';

/**
 * Avisos push al celular (Web Push): llegan aunque doGui esté cerrado o la pantalla bloqueada.
 * El service worker los muestra (public/push-sw.js). En iPhone solo funcionan con la app
 * instalada en la pantalla de inicio (iOS 16.4 o más nuevo).
 */
export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function keyBytes(base64url: string): Uint8Array {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

/** El service worker de la app (no existe en desarrollo con `vite dev`). */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null;
  return (await navigator.serviceWorker.getRegistration()) ?? null;
}

/**
 * Suscribe este navegador y lo deja a nombre de quien tiene la sesión abierta (en un
 * dispositivo compartido, la última persona que entró). Requiere el permiso de notificaciones
 * ya concedido. Devuelve false si no se puede (sin service worker, sin claves en el servidor…).
 */
export async function enablePush(): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  const reg = await registration();
  if (!reg) return false;
  const { publicKey } = await apiFetch<{ publicKey: string | null }>('/push/key');
  if (!publicKey) return false;
  const key = keyBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  // Si el servidor cambió de claves, la suscripción vieja ya no sirve.
  if (sub && !sameKey(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe().catch(() => undefined);
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) return false;
  await apiFetch('/push/subscription', {
    method: 'POST',
    body: { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } },
  });
  return true;
}

/**
 * Al cerrar sesión: los avisos dejan de llegar a esa persona. El navegador conserva su
 * suscripción, y la siguiente persona que entre en este dispositivo la toma a su nombre.
 */
export async function disablePush(): Promise<void> {
  const sub = await (await registration())?.pushManager.getSubscription();
  if (!sub) return;
  await apiFetch('/push/subscription', { method: 'DELETE', body: { endpoint: sub.endpoint } });
}
