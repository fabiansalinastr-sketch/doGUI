# Decisiones de diseño

Registro breve de decisiones importantes. Formato: fecha · decisión · motivo.

## Etapa 1 — Base del proyecto

- **2026-11-07 · Respuestas a las preguntas iniciales aceptadas tal cual.** Servidor pensado para
  nube pero que corre igual en local; offline = wifi inestable. Sin conexión solo se permite crear
  pedidos/rondas y marcar entregado. Servicio 10 % sobre la base sin IVA; IVA solo sobre ítems;
  descuento antes de impuestos; redondeo half-up a centavos por línea de impuesto. Consumidor final
  bloqueado sobre USD 50 (configurable). Una caja abierta por restaurante. Cajero, mesero y cocina
  entran con PIN en dispositivo vinculado; el dueño con correo y contraseña. COCINA puede marcar
  "agotado" los platos de su propia estación.
- **2026-11-07 · Enums como objetos `as const` en `@dogui/shared`, no `enum` de TypeScript.**
  Funcionan igual en CommonJS (API) y ESM (web) y coinciden 1:1 con los enums de Prisma.
- **2026-11-07 · `shared` se compila a CommonJS para la API, la web lo consume como código fuente.**
  Vite tiene un alias a `packages/shared/src` y Jest un `moduleNameMapper`; así no hace falta
  recompilar shared para la web ni para los tests. Por eso `pnpm typecheck/test/dev` compilan
  shared primero.
- **2026-11-07 · Jest (no Vitest) en la API.** NestJS necesita `emitDecoratorMetadata`, que esbuild
  (Vitest) no emite; ts-jest usa el compilador de TypeScript. Vitest en `shared` y `web`.
- **2026-11-07 · En Docker la web se compila y la sirve Caddy**, que además hace de proxy a la API
  (`/api`, `/socket.io`) y emite certificados HTTPS con una CA local (`tls internal`). HTTPS es
  obligatorio para service worker, vibración y notificaciones desde el celular por IP. Para
  desarrollo diario se usa `pnpm dev` en el host (Vite con proxy) y Docker solo para Postgres.
- **2026-11-07 · Montos en centavos enteros y porcentajes en puntos básicos** (1500 = 15 %). Toda
  conversión texto↔centavos pasa por `parseToCents`/`formatCents` de shared, sin punto flotante.
- **2026-11-07 · Formato único de error** (`ApiErrorBody`) con mensajes en español, aplicado por un
  filtro global; los errores de validación incluyen `details` por campo.
