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
- **2026-11-07 · Docker: `default_sni` en Caddy.** Al entrar por IP (`https://192.168.x.x`) el
  cliente no envía SNI y el handshake TLS fallaba; Caddy usa por defecto el certificado de la IP.
- **2026-11-07 · Formato único de error** (`ApiErrorBody`) con mensajes en español, aplicado por un
  filtro global; los errores de validación incluyen `details` por campo.

## Etapa 2 — Modelo de datos y seed

- **2026-11-07 · Cambios respecto al modelo mínimo del documento:**
  - `Table` se llama `DiningTable` (tabla `dining_tables`) para no chocar con la palabra `table`.
  - **El estado de la mesa no se guarda**: libre / ocupada / por cobrar se deriva del pedido
    abierto. Así nunca se desincroniza.
  - **`OrderRound`**: cada envío a cocina es una ronda; una tarjeta del KDS = ronda × estación.
  - **`Bill`**: cada parte de la cuenta (sin dividir hay una sola). Congela los totales y la
    configuración usada (IVA, servicio) al momento de cobrar.
  - **`Device` y `RefreshToken`**: vinculación de dispositivos compartidos y sesiones revocables.
  - `Order.number` correlativo por restaurante (`Restaurant.orderSeq`) para mostrar "Pedido #23".
  - `Invoice` copia los datos del cliente en columnas (no JSON) para facilitar reportes.
- **2026-11-07 · Restricciones en SQL dentro de la migración inicial** (Prisma no las expresa):
  una sola caja abierta por restaurante y un solo pedido abierto por mesa (índices únicos
  parciales), y `CHECK` de montos/cantidades no negativos. Hay tests e2e que las verifican.
- **2026-11-07 · PIN: bcrypt + `pinLookup` (HMAC-SHA256 con un pepper fuera de la BD).** bcrypt
  verifica; el HMAC permite buscar al usuario por PIN y exigir unicidad por restaurante. Con solo
  10 000 PIN posibles, el pepper evita que una copia de la BD baste para descubrirlos.
- **2026-11-07 · `bcryptjs` (JS puro)** en vez de `bcrypt` nativo: sin compilación en Windows ni
  en Alpine.
- **2026-11-07 · El correo del usuario es único global**: el dueño inicia sesión solo con correo y
  contraseña, sin elegir restaurante.
- **2026-11-07 · Cálculo de totales y validación de cédula/RUC adelantados a esta etapa** (en
  `@dogui/shared`), porque el seed necesita cuentas consistentes. La caja (etapa 8) los reutiliza.
- **2026-11-07 · RUC validado con módulo 11 estricto** para sociedades (tercer dígito 9) y
  sector público (6). Riesgo conocido: algunos RUC de sociedades emitidos recientemente no cumplen
  el módulo 11; si aparece un caso real, se relaja la regla para sociedades.
- **2026-11-07 · Seed determinístico** (generador con semilla) que hace `TRUNCATE` de todas las
  tablas y se niega a correr con `NODE_ENV=production` salvo `SEED_ALLOW_PRODUCTION=si`. Verifica
  al final que los pagos sumen el total de cada cuenta, que el efectivo esperado de cada cierre sea
  correcto y que ningún pago quede fuera del horario de su caja.
- **2026-11-07 · Prisma 6** (no 7) y scripts con `dotenv-cli` para leer el `.env` de la raíz del
  monorepo. En Docker, la API aplica `prisma migrate deploy` al arrancar.
