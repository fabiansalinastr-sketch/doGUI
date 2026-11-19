import { registerSW } from 'virtual:pwa-register';

/** Cada cuánto se pregunta al servidor si hay una versión nueva (con la app abierta). */
const CHECK_EVERY_MS = 5 * 60_000;
/** Solo se busca la versión nueva si nadie tocó la pantalla en este tiempo. */
const IDLE_MS = 90_000;

/**
 * Actualización de la app instalada. Antes solo se buscaba una versión nueva al abrir la app,
 * así que una tablet de cocina o el celular del mesero, abiertos todo el día, seguían con la
 * versión vieja hasta que alguien recargaba a mano.
 *
 * Ahora se busca cada 5 minutos y al salir de la app, pero solo en momentos que no estorban:
 * con la app en segundo plano, o con la pantalla sin tocar un rato y nadie escribiendo. Si hay
 * versión nueva se instala y la app se recarga sola (registerType «autoUpdate»). Lo pendiente
 * no se pierde: el pedido en armado y los envíos sin conexión quedan guardados en el equipo.
 */
export function startPwaUpdates(): void {
  if (!('serviceWorker' in navigator)) return;
  let lastTouch = Date.now();

  for (const ev of ['pointerdown', 'keydown', 'scroll'] as const) {
    window.addEventListener(ev, () => (lastTouch = Date.now()), { passive: true, capture: true });
  }

  registerSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      const check = () => {
        const hidden = document.visibilityState === 'hidden';
        const idle = Date.now() - lastTouch >= IDLE_MS && !typing();
        if (navigator.onLine && (hidden || idle)) void reg.update().catch(() => undefined);
      };
      setInterval(check, CHECK_EVERY_MS);
      document.addEventListener('visibilitychange', check);
    },
  });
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
