/* global self */
/* Avisos push de doGui. Lo carga el service worker de la app (vite.config.ts → importScripts).
 * El servidor envía { title, body, url, tag } (apps/api/src/push/push.module.ts). */

self.addEventListener('push', (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    msg = { title: 'doGui', body: event.data ? event.data.text() : '' };
  }
  const title = msg.title || 'doGui';
  const options = {
    body: msg.body || '',
    tag: msg.tag,
    // Un aviso nuevo con la misma etiqueta vuelve a sonar y vibrar.
    renotify: Boolean(msg.tag),
    icon: '/icon-192.png',
    badge: '/favicon-64.png',
    vibrate: [200, 100, 200],
    data: { url: msg.url || '/' },
  };
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      // Con doGui abierto y a la vista ya hay aviso en pantalla (con sonido): no se repite.
      if (wins.some((w) => w.visibilityState === 'visible' && w.focused)) return undefined;
      return self.registration.showNotification(title, options);
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (wins) => {
      const win = wins.find((w) => w.url.startsWith(self.location.origin));
      if (win) {
        await win.focus();
        if ('navigate' in win) return win.navigate(url).catch(() => undefined);
        return undefined;
      }
      return self.clients.openWindow(url);
    }),
  );
});
