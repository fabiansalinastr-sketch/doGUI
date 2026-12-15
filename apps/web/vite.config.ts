import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const API_TARGET = process.env.VITE_API_PROXY ?? 'http://localhost:3000';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // La web consume el código fuente de shared directamente (ESM, sin compilar).
      '@dogui/shared': fileURLToPath(
        new URL('../../packages/shared/src/index.ts', import.meta.url),
      ),
    },
  },
  plugins: [
    react(),
    VitePWA({
      // La versión nueva espera a que se aplique: src/lib/pwaUpdate.ts muestra «Actualizar» y la
      // aplica sola cuando nadie está usando la pantalla (así no recarga en medio de un pedido).
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon-32.png', 'favicon-64.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'doGui',
        short_name: 'doGui',
        description: 'Restaurantes e inventarios: pedidos, cocina, caja, stock y ventas',
        lang: 'es-EC',
        start_url: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#131211',
        theme_color: '#131211',
        // PNG para instalar en Android; SVG como respaldo nítido en el resto.
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // La app abre sin conexión: el "cascarón" (HTML, JS, CSS, íconos) queda precacheado y
        // cualquier ruta de la PWA cae en index.html. Los datos los maneja la app (IndexedDB y
        // copias locales), por eso /api no pasa por el service worker.
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api/, /^\/socket\.io/],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,mp3}'],
        // Avisos push al celular: los muestra este archivo (public/push-sw.js).
        importScripts: ['/push-sw.js'],
        // Fotos de los platos (de otros sitios): la primera vez que se ven quedan guardadas en el
        // dispositivo, así el menú sigue mostrándolas sin conexión. Pocas, porque una imagen de
        // otro dominio ocupa bastante espacio de almacenamiento.
        runtimeCaching: [
          {
            // Fotos de platos: subidas a doGui (/api/media/…) o de otros sitios.
            urlPattern: ({ request, sameOrigin, url }) =>
              request.destination === 'image' &&
              (!sameOrigin || url.pathname.startsWith('/api/media/')),
            handler: 'CacheFirst',
            options: {
              cacheName: 'dogui-fotos',
              expiration: { maxEntries: 60, maxAgeSeconds: 30 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  server: {
    host: true,
    port: 5173,
    proxy: {
      // Igual que Caddy en producción: sin guardar en caché y, si la API no responde (por ejemplo
      // mientras se reinicia en modo watch), 502 en vez del 500 vacío de Vite. Así la app lo
      // trata como "sin conexión" y no muestra «Ocurrió un error inesperado».
      '/api': {
        target: API_TARGET,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyRes', (res) => {
            res.headers['cache-control'] ??= 'no-store';
          });
          proxy.on('error', (_err, _req, res) => {
            if ('writeHead' in res && !res.headersSent && !res.writableEnded) {
              res.writeHead(502, { 'Content-Type': 'text/plain' }).end();
            }
          });
        },
      },
      '/socket.io': { target: API_TARGET, ws: true, changeOrigin: true },
    },
  },
});
