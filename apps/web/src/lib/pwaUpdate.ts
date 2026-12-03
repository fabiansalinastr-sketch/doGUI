import { registerSW } from 'virtual:pwa-register';

/** Cada cuánto se pregunta al servidor si hay una versión nueva (con la app abierta). */
const CHECK_EVERY_MS = 5 * 60_000;
/** Sin tocar la pantalla este tiempo, la versión nueva se aplica sola. */
const IDLE_MS = 90_000;

type Listener = (ready: boolean) => void;
const listeners = new Set<Listener>();
let ready = false;
let apply: ((reload?: boolean) => Promise<void>) | null = null;
let lastTouch = Date.now();

/** Avisa cuando hay una versión nueva lista para aplicar (para mostrar «Actualizar»). */
export function onUpdateReady(fn: Listener): () => void {
  listeners.add(fn);
  fn(ready);
  return () => listeners.delete(fn);
}

/** Aplica ya la versión nueva (recarga la app). */
export function applyUpdate(): void {
  void apply?.(true);
}

/**
 * Actualización de la app instalada (y de la pestaña del navegador).
 *
 * Se busca una versión nueva al abrir la app, cada vez que se vuelve a ella y cada 5 minutos.
 * Cuando hay una lista, la app muestra «Hay una versión nueva · Actualizar» para aplicarla con
 * un toque, y además se aplica sola en un momento que no estorba: con la app en segundo plano o
 * con la pantalla sin tocar un rato y nadie escribiendo. Lo pendiente no se pierde: el pedido en
 * armado y los envíos sin conexión quedan guardados en el equipo.
 */
export function startPwaUpdates(): void {
  if (!('serviceWorker' in navigator)) return;

  for (const ev of ['pointerdown', 'keydown', 'scroll'] as const) {
    window.addEventListener(ev, () => (lastTouch = Date.now()), { passive: true, capture: true });
  }

  const applyIfQuiet = () => {
    if (!ready) return;
    const hidden = document.visibilityState === 'hidden';
    const idle = Date.now() - lastTouch >= IDLE_MS && !typing();
    // El cliente que escanea un QR o abre la tienda debe ver la versión de hoy: ahí se aplica
    // enseguida (su pedido en armado queda guardado en el equipo), salvo mientras escribe.
    const customer = isCustomerPage() && !typing();
    if (hidden || idle || customer) applyUpdate();
  };

  apply = registerSW({
    immediate: true,
    onNeedRefresh() {
      ready = true;
      listeners.forEach((fn) => fn(true));
      applyIfQuiet();
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      // Preguntar no molesta (no recarga nada): se hace siempre que haya conexión.
      const check = () => {
        if (navigator.onLine) void reg.update().catch(() => undefined);
      };
      setInterval(() => {
        check();
        applyIfQuiet();
      }, CHECK_EVERY_MS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
        else applyIfQuiet();
      });
      window.addEventListener('focus', check);
      window.addEventListener('online', check);
    },
  });
  // Mientras haya una versión esperando, se revisa seguido si ya se puede aplicar sola.
  setInterval(applyIfQuiet, 30_000);
}

/** Páginas del cliente (carta QR, tienda y pedidos online, su seguimiento): sin personal. */
function isCustomerPage(): boolean {
  return /^\/(m|t|pedir)\//.test(location.pathname);
}

function typing(): boolean {
  const el = document.activeElement;
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  );
}
