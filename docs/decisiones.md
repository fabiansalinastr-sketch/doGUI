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

## Etapa 3 — Autenticación, roles y aislamiento

- **2026-11-07 · Aislamiento multi-restaurante centralizado.** El `JwtAuthGuard` pone al usuario
  en la petición; el `TenantInterceptor` abre un contexto (`AsyncLocalStorage`) con su
  `restaurantId`; `TenantPrismaService.db` es un cliente Prisma extendido que, en **toda**
  operación, agrega `restaurantId` al `where` y lo fija en `data`. Sin usuario en contexto,
  cualquier consulta falla (cerrado por defecto). La lógica vive en una función pura
  (`tenancy/scope.ts`) con tests unitarios, y hay tests e2e con dos restaurantes.
  - `PrismaService` (sin filtro) solo se usa en autenticación, health y el seed.
  - Limitaciones: las escrituras anidadas deben pasar `restaurantId` explícito, y `$queryRaw`
    (reportes) debe filtrar a mano con `requireRestaurantId()`.
  - `runWithTenant` encadena las consultas perezosas de Prisma dentro del contexto; sin esto,
    una consulta devuelta sin `await` se ejecutaba fuera y fallaba.
- **2026-11-07 · Tokens.** Acceso: JWT de 15 min firmado con `JWT_ACCESS_SECRET`, sin consultar
  la BD en cada petición. Refresh: valor aleatorio opaco guardado como SHA-256, de un solo uso
  (rotación). Si un refresh ya usado reaparece después de 30 s se asume robo y se revocan todas
  las sesiones del usuario; dentro de esos 30 s se trata como carrera entre pestañas. Sesión por
  PIN: 16 h (un turno). Sesión del dueño: 30 días.
- **2026-11-07 · Dispositivos vinculados.** El dueño vincula el equipo; el token del dispositivo
  (aleatorio, guardado como hash) queda en `localStorage` y permite entrar solo con PIN.
  Desvincular revoca todas las sesiones abiertas en ese equipo. Al vincular, la sesión del dueño
  en ese equipo se cierra.
- **2026-11-07 · Bloqueo de PIN por dispositivo, no por usuario.** Un PIN incorrecto no
  identifica a nadie, así que se cuentan los fallos por dispositivo: 5 seguidos → 2 min de
  bloqueo (migración 2 movió los contadores de `users` a `devices`). Además hay límite de
  peticiones por IP (`@nestjs/throttler`, 20/min en login y PIN); la API confía en
  `X-Forwarded-For` solo desde loopback/red privada (Caddy).
- **2026-11-07 · Solo el dueño tiene correo y contraseña.** Los demás roles usan PIN. Los
  usuarios no se borran (el historial los referencia): se desactivan. No se puede desactivar ni
  cambiar el rol propio, y siempre debe quedar al menos un dueño activo. Cambiar PIN, contraseña,
  rol o desactivar cierra las sesiones de esa persona.
- **2026-11-07 · El dueño puede abrir todas las vistas** (mesero, cocina, caja) para supervisar.
- **2026-11-07 · En la web, el token de acceso vive solo en memoria y el refresh en
  `localStorage`** (necesario para que la PWA sobreviva a recargas y funcione sin conexión). La
  renovación se serializa entre pestañas con Web Locks porque el refresh es de un solo uso.
- **2026-11-07 · Migraciones nuevas en este entorno** se generan con `prisma migrate diff`
  (el `migrate dev` interactivo no corre en terminales no interactivas) y la carpeta se nombra con
  la hora **UTC**, igual que las que crea Prisma, para que el orden sea correcto.

## Etapa 4 — Menú, estaciones, mesas y tiempo real

- **2026-11-07 · Socket.IO autenticado con el mismo JWT** (en `auth.token` del handshake). Al
  conectar, el socket entra a `restaurant:{id}` y, según el rol, a `restaurant:{id}:dueno`,
  `restaurant:{id}:caja` y `waiter:{userId}`. `RealtimeService` toma el restaurante del contexto,
  así un módulo no puede avisar a otro restaurante por error (hay test e2e). Las acciones van
  siempre por REST; el socket solo avisa cambios.
- **2026-11-07 · `menu.changed` lleva el plato cuando cambia su disponibilidad.** La app del
  mesero lo oculta al instante con ese dato y luego recarga el menú completo (agrupando varios
  cambios en 400 ms). El menú se guarda en `localStorage` por restaurante, base del modo sin
  conexión de la etapa 7.
- **2026-11-07 · `GET /menu` incluye platos no disponibles** (con `available: false`): la app del
  mesero los oculta y la pantalla de cocina los usa para volver a habilitarlos.
- **2026-11-07 · Nada del menú se borra.** Platos: se archivan (los pedidos históricos los
  referencian) y se pueden restaurar. Estaciones, categorías y mesas: se desactivan. No se puede
  desactivar una estación con platos ni una mesa con pedido abierto.
- **2026-11-07 · Orden de aparición** con endpoints `POST /…/reorder` que reciben la lista
  completa de ids; si alguno no es del restaurante, falla sin cambiar nada.
- **2026-11-07 · COCINA puede marcar platos agotados/disponibles** (pantalla de cocina), además
  del dueño. Cada cambio queda en `DomainEvent` (`menu.disponibilidad`) con quién lo hizo.
- **2026-11-07 · Porcentajes en la interfaz, puntos básicos en la API**: el dueño escribe "15" o
  "12,5" y se guarda 1500 / 1250.
- **2026-11-07 · Lista de disponibilidad en cocina con orden estable (alfabético).** Si un plato
  saltara de lugar al agotarlo, el siguiente toque en la tablet caería sobre otro plato.
- **2026-11-07 · Una pestaña nunca adopta la sesión de otra persona.** El refresh vive en
  `localStorage` y lo comparten las pestañas del navegador: si en otra pestaña entra otra persona,
  al renovar esta pestaña detecta el cambio de usuario y vuelve al PIN (tests en
  `apps/web/src/auth/session.test.ts`). Para usar varios roles a la vez en un mismo equipo, usar
  ventanas de incógnito o perfiles distintos.

## Etapa 5 — Pedidos y división por estación

- **2026-11-08 · El dueño pasa cualquier `@Roles(...)` en la API.** "Ve todo" ya valía en la web;
  la API lo excluía y el dueño no podía, por ejemplo, cancelar un plato. Se resolvió en el guard.
- **2026-11-08 · La división por estación no se guarda: se deriva.** Cada ítem lleva su
  `stationId` (copiado del plato al pedir). Al enviar una ronda, `splitByStation` agrupa los ítems
  y cada estación recibe por socket (`kds.ticketNew`, sala `station:{id}`) SOLO su parte. Una
  tarjeta del KDS = ronda × estación. La pantalla de cocina se suscribe con `station.join` (con
  acuse; se valida que la estación sea de su restaurante).
- **2026-11-08 · Idempotencia por `clientId` en pedido, ronda e ítems.** Los ids los genera el
  dispositivo al pulsar "Enviar" y el carrito los conserva: si el envío falla y se reintenta, el
  servidor devuelve lo ya creado (HTTP 200 en vez de 201) sin duplicar. Es la base del modo sin
  conexión (etapa 7). `crypto.randomUUID` no existe al abrir la app por http://IP (no es contexto
  seguro), así que hay un generador con `getRandomValues`.
- **2026-11-08 · Numeración del pedido** con `Restaurant.orderSeq`, incrementado en la misma
  transacción que crea el pedido.
- **2026-11-08 · Reglas de cancelación.** PENDIENTE: el mesero cancela libremente (motivo
  opcional). EN_PREPARACION, LISTO o ENTREGADO: solo dueño o cajero, con motivo obligatorio. La
  cancelación se condiciona al estado leído, para no pisar un cambio simultáneo de cocina. La
  estación recibe `kds.itemCancelled`.
- **2026-11-08 · Pedir algo más después de pedir la cuenta reabre la mesa** (POR_COBRAR → ABIERTO).
- **2026-11-08 · «Liberar mesa»** (`close-empty`) solo si no queda nada por cobrar. Con platos
  por cobrar, el pedido se cierra en caja (etapa 8).
- **2026-11-08 · Mover pedido solo a una mesa libre**; el índice único parcial lo garantiza
  incluso con dos movimientos simultáneos.
- **2026-11-08 · Carrito del mesero en `sessionStorage`, por mesa** (no se pierde al navegar). Un
  mismo plato sin notas suma cantidad; con notas va en línea aparte, y «Separar uno» permite
  indicar algo distinto para una sola unidad.
- **2026-11-08 · El seed crea 4 pedidos abiertos "ahora"** (mesas 2, 5, 7 y 9), con platos en
  todos los estados, para que mesero, cocina y caja tengan datos al entrar.

## Etapa 6 — Pantalla de cocina (KDS) y avisos al mesero

- **2026-11-08 · Una tarjeta del KDS es ronda × estación y se calcula al pedirla.** Se muestra
  mientras tenga algo PENDIENTE o EN_PREPARACION; incluye también sus platos listos (con ✓) y
  cancelados (tachados, con el motivo), para que cocina vea el contexto completo. Orden: de la
  más antigua a la más nueva.
- **2026-11-08 · "Listo" directo desde pendiente** está permitido (bebidas y platos rápidos no
  pasan por "en preparación"); en ese caso se registran ambos tiempos. Las reglas de transición
  viven en `@dogui/shared` (`canKdsTransition`) con tests.
- **2026-11-08 · Cambios de estado "todo o nada" y condicionados al estado leído.** Si otra
  pantalla de la misma estación se adelantó, se responde 409 y no cambia nada.
- **2026-11-08 · Deshacer con ventana de 15 s validada en el servidor.** El cliente guarda los
  cambios que recibió (`{itemId, from, to}`) y los devuelve; el servidor solo revierte si el ítem
  sigue en el estado que dejó ese toque y dentro de la ventana. La pantalla ofrece el botón 12 s
  para no fallar justo al final. Si se deshace un "listo", el mesero recibe
  `waiter.readyUndone` y su aviso desaparece.
- **2026-11-08 · El aviso de "listo" va solo al mesero que abrió el pedido** (sala
  `waiter:{userId}`); el resto del personal ve el cambio por `order.updated`. La lista "Listos
  para llevar" muestra todas las mesas o, con «Mis mesas», solo las propias.
- **2026-11-08 · Sonido con Web Audio, sin archivos**: tonos distintos para pedido nuevo,
  cancelación y plato listo. Los navegadores bloquean audio, vibración y notificaciones hasta
  el primer toque, por eso hay botones «Activar sonido» (cocina) y «Activar avisos» (mesero).
  La notificación del sistema solo se usa si la app está en segundo plano y hay permiso.
- **2026-11-08 · La sala de estación se vuelve a unir en cada reconexión del socket** (si no, una
  tablet que perdió el wifi un momento dejaría de recibir pedidos sin que nadie lo note). La
  pantalla muestra «Reconectando…» mientras tanto y recarga al volver.
- **2026-11-08 · Diseño del KDS para tablet horizontal a 1–2 m**: mesa en 30 px, cantidades y
  platos en 24–30 px, notas en amarillo, botones de 56–64 px. Los botones van en una fila propia
  bajo el nombre: al lado, partían los nombres palabra por palabra. Alerta: borde ámbar al 75 %
  de los minutos configurados y tarjeta roja «ATRASADO» al superarlos. La estación elegida queda
  guardada en el dispositivo.
- **2026-11-08 · Eventos `item.en_preparacion`, `item.listo` e `item.entregado`** con
  `waitSeconds` (espera antes de empezar), `prepSeconds` (preparación) y `waitingSeconds`
  (tiempo listo sin entregar), para el panel del dueño y la futura capa de análisis.

## Etapa 7 — Modo sin conexión

- **2026-11-08 · Cola de envío en IndexedDB.** Sin conexión, el mesero puede abrir mesa, agregar
  rondas y marcar platos entregados; cada operación se guarda en el almacén `outbox` y sobrevive
  a recargas y a cerrar la app. Cancelar, mover mesa, pedir cuenta y caja necesitan conexión
  (los botones se desactivan y se explica por qué).
- **2026-11-08 · El motor de sincronización es lógica pura** (`offline/syncEngine.ts`) con el
  almacén y la API inyectados, y tests de cada caso. Envía en orden de llegada; todo es
  idempotente en el servidor (`clientId`), así que reenviar algo que sí llegó no lo duplica.
  - Sin red, tiempo agotado (12 s), 401 o 5xx → se detiene y deja todo pendiente.
  - Rechazo del servidor (p. ej. plato agotado) → esa operación queda en "error" con el motivo,
    las que dependen de ella esperan y el resto sigue. El mesero puede reintentar o descartar.
  - Una ronda de un pedido creado sin conexión se liga por `orderClientId`; al sincronizar se
    traduce al id que dio el servidor (guardado en el almacén `kv`).
  - Si al abrir la mesa resulta que otra persona ya la abrió mientras tanto, los platos se
    agregan como ronda nueva a ese pedido en vez de perderse.
  - Se sincroniza al abrir la app, al volver la conexión, cada 15 s si hay pendientes y con
    «Enviar ahora». Una sola sincronización a la vez, también entre pestañas (Web Locks).
- **2026-11-08 · Cada envío se registra a nombre de quien lo hizo.** Solo se envían las
  operaciones de la persona con sesión abierta; las de otra persona en el mismo dispositivo
  esperan a que vuelva a entrar con su PIN (se avisa en pantalla).
- **2026-11-08 · "Sin conexión" = sin red O sin respuesta del servidor.** `navigator.onLine` no
  basta (el wifi puede estar conectado sin salida): cada petición actualiza un indicador de
  alcance del servidor; 502-504 del proxy cuentan como sin conexión.
- **2026-11-08 · Copias locales de lectura** (menú, mesas, estado de mesas, pedido de cada mesa,
  platos listos) en `localStorage`, por restaurante. Se **precargan al entrar** un mesero y cada
  5 minutos: si no, un mesero al que se le cae el wifi antes de abrir el menú no podría tomar
  pedidos (lo detectó la prueba en el navegador). La pantalla avisa cuando muestra datos
  guardados y de qué hora son.
- **2026-11-08 · Abrir la app sin conexión** retoma la última sesión confirmada (guardada al
  iniciar sesión) mientras el refresh siga guardado; al volver la conexión se confirma con el
  servidor. Si el servidor había rechazado la sesión, no hay modo sin conexión.
- **2026-11-08 · Sin conexión no se puede volver a entrar con PIN** (se valida en el servidor):
  «Cambiar usuario» sin red pide confirmación y lo advierte, igual que si hay envíos pendientes.
- **2026-11-08 · Entregar es idempotente en la API**: lo ya entregado se ignora (antes respondía
  409, indistinguible de "no está listo"), así un reenvío desde la cola no es un error.
- **2026-11-08 · Service worker (Workbox) precachea el cascarón de la app** (HTML, JS, CSS,
  íconos, manifiesto) y sirve `index.html` para cualquier ruta. `/api` y `/socket.io` no pasan por
  él: los datos los maneja la app. Íconos PNG 192/512 y "maskable" generados desde el SVG.
- **2026-11-08 · `DATABASE_URL` local con `127.0.0.1` en vez de `localhost`.** En Windows,
  `localhost` puede resolverse por IPv6 y el reenvío de puertos de Docker Desktop falló de forma
  intermitente ("Can't reach database server") con Postgres arriba. Es una hipótesis: si vuelve
  a ocurrir con 127.0.0.1, la causa es otra.

## Etapa 8 — Caja

- **2026-11-08 · Una "cuenta" (Bill) por parte.** Sin dividir hay una sola; en partes iguales o
  por platos, una por parte. Cada parte congela totales y configuración (IVA, servicio) al
  generarse, tiene sus pagos (pueden ser mixtos) y su comprobante. El pedido se cierra y la mesa
  queda libre cuando todas las partes están cobradas y ningún plato quedó fuera.
- **2026-11-08 · Partes iguales: se reparte el TOTAL** (lo que paga cada persona difiere como
  mucho en 1 centavo) y también IVA, servicio y descuento; la base sale por diferencia. Así cada
  parte es coherente por sí sola y la suma de las partes es exactamente la cuenta completa (el
  efectivo esperado cuadra al centavo). Tests con 5 montos × 7 números de partes × con/sin IVA.
- **2026-11-08 · Por platos: se reparten líneas completas**; cada plato cobrable en exactamente
  una parte (se valida en el servidor).
- **2026-11-08 · Descuento por parte**, por monto o porcentaje, solo dueño o cajero, con motivo
  obligatorio; se recalculan IVA y servicio desde el bruto de esa parte con la configuración
  congelada. Queda en `DomainEvent` con quién y por qué.
- **2026-11-08 · Cambiar los platos con la cuenta generada.** Si nada se cobró aún, agregar o
  cancelar un plato descarta la división (caja la vuelve a generar). Si alguna parte ya se cobró,
  no se permite: lo cobrado y lo consumido dejarían de cuadrar.
- **2026-11-08 · El cobro debe sumar exactamente el total.** El efectivo registra lo aplicado a
  la cuenta (`amountCents`) y aparte lo recibido y el vuelto; el efectivo esperado al cerrar es
  el inicial más lo aplicado en efectivo (el vuelto ya está descontado).
- **2026-11-08 · Cliente del comprobante.** Cédula y RUC con dígito verificador; un cliente
  nuevo necesita nombre o razón social; si ya existe, se reutiliza (y se completan datos nuevos
  sin borrar los guardados). Con **teléfono** se vincula al cliente (para clientes recurrentes)
  pero el comprobante sale a «Consumidor final», como exige el SRI. Sobre el límite configurado
  (USD 50 por defecto) hace falta cédula o RUC.
- **2026-11-08 · `FacturacionService` abstracto con implementación simulada.** Número
  `001-001-000000123` correlativo, incrementado en la misma transacción del cobro (sin huecos ni
  repetidos). La integración con el SRI será otra implementación de la misma clase. El
  comprobante dice «Documento sin validez tributaria».
- **2026-11-08 · Una caja abierta por restaurante; no se cobra con la caja cerrada.** No se
  cierra con cuentas generadas sin cobrar. Con diferencia en el efectivo, la observación es
  obligatoria. El cierre guarda totales por método, esperado, contado y diferencia.
- **2026-11-08 · Comprobante de 80 mm con la impresión del navegador** (`@page size: 80mm`):
  en pantalla se ve como ticket; al imprimir solo sale el ticket, en blanco y negro.
- **2026-11-08 · El test e2e del flujo completo** (login → mesa → pedido de 2 estaciones →
  cocina «listo» → aviso al mesero → cobro mixto → cierre cuadrado) quedó en esta etapa, porque
  con la caja ya existen todas las piezas.
- **2026-11-08 · Seed coherente con el SRI:** los clientes solo con teléfono reciben comprobante
  a consumidor final, y sobre el límite se elige siempre un cliente con cédula o RUC.

## Etapa 9 — Panel del dueño

- **2026-11-08 · Ventas = total cobrado de las cuentas pagadas, por fecha de cobro.** Incluye
  IVA, servicio y descuentos (lo que entra a caja). «Pedidos» cuenta pedidos distintos con alguna
  cuenta cobrada: un pedido dividido en 3 partes es 1 pedido. Ticket promedio = ventas ÷ pedidos.
- **2026-11-08 · Reportes en SQL con `AT TIME ZONE America/Guayaquil`.** Los límites del
  periodo se calculan en Postgres (medianoche de Ecuador → instante UTC) y las agrupaciones por día
  y hora también; así un cobro a las 23:30 de Ecuador (04:30 UTC del día siguiente) cae en su día.
  Test e2e con ese caso.
- **2026-11-08 · SQL crudo con aislamiento explícito.** Prisma no filtra `$queryRaw`, así que
  hay un único punto de entrada, `TenantPrismaService.raw(rid => sql)`, que falla sin usuario en
  contexto y entrega el restaurantId; cada tabla del FROM/JOIN filtra por él. Un test con dos
  restaurantes verifica que ningún reporte mezcla datos.
- **2026-11-08 · Periodos rápidos (hoy, 7, 30, 90 días) que terminan hoy**, comparados con el
  mismo número de días justo antes. «Hoy en vivo» se compara con el mismo día de la semana pasada
  hasta la misma hora (comparar con el día completo haría parecer malo cualquier mediodía).
- **2026-11-08 · Día de la semana como promedio**, dividiendo por las veces que ese día aparece
  en el periodo (en 30 días hay 5 sábados y 4 lunes).
- **2026-11-08 · Platos más vendidos** de pedidos cobrados, por unidades, con su venta a precio
  de carta (antes de descuentos, que se aplican a la cuenta y no a cada plato).
- **2026-11-08 · Tiempo de preparación** = desde que el plato llega a cocina (envío de la ronda)
  hasta «listo». «Atrasado» = sin terminar después del tiempo de alerta configurado.
- **2026-11-08 · Clientes recurrentes** = clientes identificados (cédula, RUC o teléfono) con 2
  visitas o más en el periodo. La identificación se muestra enmascarada (`171•••4065`).
- **2026-11-08 · Descuentos:** se listan los de cuentas cobradas y los de cuentas aún abiertas
  (marcados), pero el total suma solo los cobrados, porque uno sin cobrar aún puede cambiar.
- **2026-11-08 · En vivo por socket, sin consultas periódicas pesadas.** El panel recarga con
  `bill.paid`, `order.updated`, `cash.sessionUpdated` y `tables.changed` (agrupando ráfagas),
  y cada minuto solo la parte «hoy» para que avancen los minutos de espera de cocina.
- **2026-11-08 · Gráficos en SVG propio, sin librería.** Son pocos (columnas, barras, barra de
  partes) y así la app no suma peso. Una sola serie por gráfico, sin doble eje; colores validados
  contra la superficie oscura (incluido daltonismo); tooltip al pasar el mouse o tocar y la misma
  información en «Ver como tabla». Estados (atrasado, faltante) llevan ícono y texto, no solo
  color.
- **2026-11-08 · Historial de cierres** reutiliza `GET /cash-sessions` (caja y dueño); no se
  creó un endpoint aparte.

## Marca y pulido visual

- **2026-11-09 · Logo «doGui».** El isotipo (la "D" con punto en relieve, tono sobre tono) se
  redibujó en SVG a partir de la imagen entregada, para que se vea nítido en todos los tamaños;
  los PNG de la PWA (192, 512, maskable y apple-touch) se generan desde ese SVG. El logotipo usa
  Nunito ExtraBold, autoalojada (funciona sin conexión), solo en las pantallas de ingreso. El nombre
  visible pasa a «doGui»; los identificadores del código siguen siendo `dogui`.
- **2026-11-09 · Paleta de marca tomada del logo.** El naranja del cuerpo del logo es `brand-600`
  (#d4692b). Los botones usan `brand-700` (#b9521b), que con texto blanco da 4,9:1 (el naranja
  anterior daba 3,6:1, por debajo de lo legible); el texto naranja sobre fondo oscuro usa
  `brand-500`.
- **2026-11-09 · Íconos dibujados en vez de emojis** (lucide-react): flechas de volver, imprimir,
  avisos, campana, borrar del PIN, pendiente de envío, subir/bajar. Emojis y símbolos se ven
  distintos en cada teléfono.
- **2026-11-09 · Encabezado sin etiqueta sobre el título:** primero la pantalla, debajo el
  restaurante en gris.
- **2026-11-09 · Detalles del navegador con la marca:** foco visible por teclado, selección de
  texto, cursor de escritura y barras de desplazamiento.
- **2026-11-09 · Movimiento.** Botones: se hunden al presionar (scale 0.97, 75 ms) y vuelven en
  150 ms. Modales: en celular suben desde abajo como hoja (320 ms, curva tipo iOS); en pantallas
  grandes aparecen centrados con un leve zoom (200 ms). Avisos de «plato listo»: bajan desde
  arriba. Los efectos `hover` solo se aplican con mouse (en tablets se quedaban "pegados"). Con
  «reducir movimiento» del sistema solo queda un fundido.

## Varios restaurantes (alta de clientes)

- **2026-11-09 · Alta por comando, no por pantalla (por ahora).** `pnpm restaurante:crear` (o
  `docker:restaurante:crear`) se ejecuta en el servidor: solo quien administra la plataforma
  puede crear restaurantes, sin abrir una pantalla de "super-admin" en internet. Un panel de
  plataforma queda para cuando haya más clientes.
- **2026-11-09 · El restaurante nace vacío** (solo el dueño y la configuración por defecto): cada
  cliente arma su menú, mesas y empleados. Se valida el RUC (dígito verificador) y el teléfono; el
  correo del dueño debe ser único en toda la plataforma (el inicio de sesión es por correo).
- **2026-11-09 · Contraseña temporal generada** (12 caracteres sin letras confusas) si no se da
  una; se muestra una sola vez y no se guarda en claro. El dueño la cambia en Usuarios.
- **2026-11-09 · El seed ya no borra todo:** solo reemplaza el restaurante de ejemplo (`el-fogon`)
  y se niega si un correo de prueba ya lo usa otro restaurante. El borrado por restaurante
  (`deleteRestaurants`) es una sola transacción y lo comparten el seed y los tests.
- **2026-11-09 · Evento `plataforma.restaurante_creado`** en `DomainEvent`, para el historial.

## Nombre en la mesa y platos en varias estaciones

- **2026-11-09 · «A nombre de» opcional** en el pedido (`Order.guestName`, hasta 60 caracteres):
  se escribe al abrir la mesa o después («Cambiar»). Se ve en las tarjetas de mesas, la pantalla
  de la mesa, la tarjeta de cocina, la caja y el panel (anulaciones y descuentos). No reemplaza
  la cédula/RUC del comprobante. Sin conexión, el nombre va en la cola como el resto del pedido.
- **2026-11-09 · Platos con partes en varias estaciones.** El plato tiene su estación principal y
  `extraStationIds`. Al pedirlo se crea el ítem principal (con precio) y una **parte** por cada
  estación adicional: una fila de `order_items` con `parentItemId`, precio 0 (restricción en la
  base) y el mismo nombre, cantidad y notas. Así la pantalla de cocina, sus estados, el deshacer y
  los tiempos por estación funcionan sin cambios: cada estación ve el plato completo (decisión del
  dueño: sin detallar qué parte le toca).
- **2026-11-09 · Estado combinado** (`combinedStatus`): listo cuando TODAS las estaciones lo
  terminaron; en preparación apenas una empieza. El mesero ve un solo plato con el avance
  («Cocina + Parrilla ✓ (1 de 2 listo)») y recibe **un solo aviso** cuando la última estación
  termina. Entregar o cancelar actúa sobre el plato completo.
- **2026-11-09 · Las partes no se cobran ni se cuentan dos veces:** caja, comprobante, «platos más
  vendidos» y anulaciones usan solo el ítem principal; el tiempo de preparación por estación sí
  cuenta cada parte en su estación.
- **2026-11-09 · Idempotencia:** el `clientId` de cada parte se deriva del del plato y la estación
  (hash estable), así un reenvío sin conexión no duplica partes.
- **2026-11-09 · Una estación usada como adicional no se puede desactivar** (igual que la principal).

## Plataforma doGui (administrador del sistema)

- **2026-11-09 · Cuenta de plataforma separada de los restaurantes** (`platform_admins`): no
  tiene restaurante ni rol, entra en `/plataforma` y se crea por comando en el servidor
  (`plataforma:admin`), nunca desde la web.
- **2026-11-09 · Sesiones que no se mezclan.** El token de plataforma se firma con un secreto
  derivado (HMAC de `JWT_ACCESS_SECRET`) y audiencia propia: un token de restaurante no sirve en
  la plataforma ni al revés (test e2e). Dura 8 horas y vive solo en la pestaña (sessionStorage).
- **2026-11-09 · Única parte que consulta varios restaurantes a la vez**, por eso usa el cliente
  Prisma sin filtro y vive detrás de su propio guard. El cliente filtrado por restaurante, en
  cambio, se niega a tocar `PlatformAdmin` (test).
- **2026-11-09 · Los PIN no se muestran: solo si existen.** Se guardan con hash (bcrypt + HMAC
  para buscarlos), que no se puede revertir. Decisión del dueño de doGui: solo ver, sin
  restablecer desde el panel. Un test verifica que la API no devuelve hashes ni PIN.
- **2026-11-09 · Suspensión sin borrar datos.** Bloquea el ingreso con correo y con PIN, la
  renovación de sesión y la carga de la app; revoca los refresh tokens y cierra los sockets del
  restaurante. Un token de acceso ya emitido sigue valiendo hasta que vence (máximo 15 min),
  para no consultar la base en cada petición. Queda en el historial del restaurante
  (`DomainEvent`) con el correo del administrador y el motivo.
- **2026-11-09 · Actividad por restaurante:** ventas y pedidos cobrados del mes (hora de Ecuador)
  y último uso (último pedido, ingreso o uso de un dispositivo).
- **2026-11-09 · Restablecer la contraseña de un dueño** desde el panel de plataforma o con el
  comando `usuario:clave`. No se puede "recuperar" (está cifrada): se reemplaza por una temporal
  que se muestra una sola vez, se cierran las sesiones abiertas de ese dueño y queda en el
  historial del restaurante con el correo del administrador.

## Tipografía e imágenes

- **2026-11-09 · Nunito en toda la app** (antes, la letra del sistema, distinta en cada celular).
  Es la del logo; versión variable solo latín, un archivo de 39 KB incluido en la app (funciona sin
  conexión, licencia SIL OFL en `apps/web/src/assets/fonts`). Sus cifras ya son de ancho fijo, así
  los montos se alinean en columnas.
- **2026-11-09 · Pesos más livianos:** el peso 900 («black») pasa a 800 en toda la app; en Nunito
  el 900 se ve apretado. Títulos con `text-wrap: balance` y párrafos con `pretty`.
- **2026-11-09 · Fotos de los platos** (antes se guardaban pero no se mostraban): miniatura
  cuadrada en el menú del mesero, en Administrar → Menú y como vista previa en el formulario. Espacio
  reservado (nada salta al cargar), fundido de 200 ms y un ícono si no hay foto o no carga. Si ningún
  plato tiene foto, el menú no reserva cuadros vacíos.
- **2026-11-09 · Fotos sin conexión:** el service worker guarda las fotos ya vistas (hasta 60, 30
  días), porque vienen de otros sitios y sin internet no cargarían.

## Revisión de seguridad, errores y rendimiento

- **2026-11-09 · Postgres solo en este computador** (`127.0.0.1:5432`): antes el puerto quedaba
  abierto a toda la red local. Lo usan `pnpm dev` y los respaldos, que corren en la misma PC.
- **2026-11-09 · Cabeceras de seguridad en Caddy:** CSP estricta (solo scripts propios, sin
  iframes ajenos), `nosniff`, `X-Frame-Options DENY`, `Referrer-Policy no-referrer`,
  `Permissions-Policy` sin cámara/micrófono/ubicación. Límite de 1 MB por petición y tiempos
  máximos de lectura (protege de conexiones lentas que ocupan el servidor).
- **2026-11-09 · Límites contra abuso:** ingreso a la plataforma 10 intentos/min; máximo 30
  conexiones en vivo por dispositivo; mensajes del socket de hasta 16 KB.
- **2026-11-09 · Errores del lector de JSON** (cuerpo muy grande, JSON roto) responden 413/400 y
  no 500. Test de robustez que envía datos malformados a todas las rutas: ninguna da 500 ni
  muestra detalles internos.
- **2026-11-09 · scrypt en lugar de bcryptjs.** bcryptjs calcula en el hilo principal: con 8
  ingresos a la vez el resto de la API se congelaba hasta 0,8 s. scrypt (incluido en Node) corre
  en segundo plano. Los hashes antiguos siguen funcionando y se convierten al entrar.
- **2026-11-09 · Docker más rápido (de 8–10 min a 2,8 min al actualizar código):** caché de
  paquetes de pnpm entre construcciones, sin cambiar el dueño de los archivos copiados (que
  además quedan de solo lectura para la app) y fuera del
  contexto las carpetas de skills (83 MB) y los respaldos.
- **Pendiente conocido:** una conexión en vivo abierta sigue activa hasta reconectarse aunque el
  usuario se desactive (las acciones sí se rechazan: el token de acceso dura 15 min). En modo
  desarrollo (`pnpm dev`) la API escucha en toda la red: no usarlo en el restaurante.

## Preparación para la facturación del SRI

- **2026-11-09 · Datos tributarios del restaurante** (Ajustes): régimen (general, RIMPE
  emprendedor, RIMPE negocio popular), obligado a llevar contabilidad, contribuyente especial y
  dirección de la matriz. El comprobante muestra la leyenda del régimen y «OBLIGADO A LLEVAR
  CONTABILIDAD: SÍ/NO», como lo pide el SRI en la factura.
- **2026-11-09 · IVA por plato:** cada plato puede tener su propia tarifa (0 %, 5 % o 15 %); sin
  tarifa usa la general del restaurante. El pedido copia la tarifa al ítem (`OrderItem.ivaRateBp`),
  así cambiar el plato no altera cuentas ya hechas. La cuenta calcula base e IVA **por tarifa** y
  guarda el desglose (`Bill.taxBreakdown`); el descuento se reparte entre tarifas según su bruto
  (residuo de centavos a la mayor). Con una sola tarifa el resultado es idéntico al de antes y las
  cuentas antiguas (sin desglose) se leen como una sola tarifa.
- **2026-11-09 · Notas de crédito:** anulan el comprobante completo (no hay anulación parcial
  todavía). Solo el dueño las emite, con motivo y forma de devolución; requieren la caja abierta
  porque la devolución sale de ella. Numeración propia (`creditNoteSeq`) en la misma transacción,
  sin huecos. La cuenta pasa a ANULADA y deja de contar en ventas y reportes (en la fecha original
  de la venta). En la caja, los totales por método son netos de devoluciones y el efectivo
  esperado baja en lo devuelto en efectivo. Queda el evento `caja.comprobante_anulado`.
- **Para la factura electrónica real** falta: firma electrónica (.p12), clave de acceso de 49
  dígitos, XML firmado (XAdES-BES), envío a los servicios del SRI y el RIDE. Se puede hacer con un
  proveedor intermediario implementando `FacturacionService` (y lo mismo para la nota de crédito)
  sin tocar el resto del sistema.

## Carta QR y pedidos para llevar

- **2026-11-10 · Carta QR por mesa** (`/m/<código>`): el cliente la abre sin cuenta ni app. Cada
  mesa tiene un código aleatorio de 24 caracteres (`DiningTable.qrToken`), que el dueño puede
  cambiar si se filtra. La carta muestra solo nombre, descripción, precio, foto y disponibilidad
  (nada interno). Modo por restaurante (`qrMode`): apagada, solo ver (y llamar) o pedir.
- **2026-11-10 · El mesero confirma los pedidos del cliente.** Llegan como solicitudes
  (`TableRequest`) y no tocan la cocina hasta que alguien toca «Enviar a cocina»: así un QR
  fotografiado no puede mandar pedidos falsos. Al confirmar se reutiliza el flujo normal (abre la
  mesa o agrega una ronda, con el mesero como responsable). La solicitud se «toma» antes de
  enviar, así dos meseros no la envían dos veces; si falla (plato agotado) vuelve a pendiente.
- **Límites contra abuso:** 15 envíos por minuto por IP, hasta 30 platos por pedido, máximo 3
  pedidos sin confirmar por mesa, y «llamar al mesero» / «pedir la cuenta» no se repiten mientras
  no se atienden.
- **Seguimiento para el cliente:** recibido → confirmado → en preparación → va en camino →
  entregado, calculado del estado real de los platos de su ronda. La página consulta cada 6 s
  mientras haya algo en curso (sin socket: el cliente no tiene sesión).
- **2026-11-10 · Pedidos para llevar como mesas internas** («Para llevar 1, 2…», `kind = LLEVAR`):
  se reutiliza una libre o se crea otra. Caja, cocina, cuentas y comprobantes funcionan sin
  cambios. No aparecen en Administrar → Mesas, ni como destino al mover, ni cuentan como mesas
  ocupadas; en la pantalla del mesero salen aparte solo mientras tienen pedido.
- **Carteles QR imprimibles** (Administrar → Mesas → Carteles QR): 4 por hoja A4, con la
  dirección pública del servidor (`PUBLIC_URL = https://<LAN_IP>` en Docker). Si se cambia de red
  o de IP hay que reimprimirlos.

## Dominio propio (túnel de Cloudflare)

- **2026-11-10 · Túnel de Cloudflare opcional** (servicio `tunel`, perfil de Compose que solo
  arranca con `COMPOSE_PROFILES=tunel`). Cloudflare pone un certificado reconocido y entrega las
  peticiones a Caddy por HTTP dentro de Docker; no se abre ningún puerto del router. Quita el
  aviso de certificado, la dependencia de la IP y deja la carta QR accesible por 4G.
- La IP real del cliente llega en `CF-Connecting-IP` y Caddy la pasa como `X-Forwarded-For`, así
  los límites por IP (carta, ingreso, sockets) siguen siendo por cliente y no por el túnel.
- Sigue funcionando en paralelo por `https://<IP>` en la red local. Si se cae internet, el
  personal puede usar la IP; los clientes de la carta no (necesitan el dominio).
- El token del túnel vive solo en `.env` (lo pide `scripts/configurar-tunel.ps1` sin mostrarlo).

## Opciones del plato (guarnición, término, extras)

- **2026-11-10 · Grupos de opciones por plato** (`Dish.optionGroups`, JSON): nombre, mínimo y
  máximo (mínimo 1 = obligatorio) y opciones con precio extra y «agotada por hoy». Se guardan en
  el plato (sin tablas nuevas) porque siempre se leen junto con él.
- **La elección se valida en el servidor** con la misma función que usa la web
  (`resolveOptions`): opciones existentes y disponibles, sin repetir, dentro del mínimo/máximo.
  Sin la guarnición obligatoria no se puede pedir, ni desde el mesero ni desde la carta QR.
- **El precio del ítem ya incluye los extras** (`unitPriceCents = plato + extras`), así caja, IVA,
  descuentos, divisiones y comprobantes funcionan sin cambios. El ítem guarda una copia de lo
  elegido (`options`) y el texto para cocina (`optionsLabel`: «Patacones · + Huevo frito»): editar
  el menú después no cambia pedidos ya hechos.
- Se muestra en cocina (en grande, antes de las notas), en la mesa del mesero, en las
  solicitudes de la carta, en la cuenta y en el comprobante. «Repetir ronda» conserva las
  opciones.

## Supervisor, eliminar usuarios/platos y regreso

- **2026-11-11 · Rol Supervisor:** entra con PIN y puede todo lo de meseros y cocina (mesas,
  pedidos, solicitudes de la carta, pantallas de cocina de cualquier estación, marcar agotado y
  cancelar platos ya en preparación). No entra a caja, menú, usuarios, ajustes ni reportes. Se
  implementa con `roleAllowed` (compartido): el dueño puede todo y el supervisor, lo permitido a
  MESERO o COCINA. En el encabezado tiene accesos «Mesas | Cocina».
- **2026-11-11 · Eliminar de verdad lo que no tiene historial.** «Eliminar» intenta borrar; si la
  base lo impide por clave foránea (el usuario tomó pedidos o el plato se vendió), se oculta:
  usuario inactivo, sin PIN (queda libre) y con `deletedAt`; plato archivado con `deletedAt`.
  Ambos aparecen en «Eliminados» para recuperarlos. Así no se rompen comprobantes ni reportes.
- **Botón «Regresar»** en el encabezado de todas las pantallas (menos la de inicio de cada rol):
  vuelve a la anterior o, si se entró directo, al inicio del rol.
- **Administrar más ordenado en celular:** la columna de categorías va al costado solo en
  pantallas anchas; en filas de platos y usuarios el nombre nunca se aplasta (las acciones bajan
  a otra línea) y, con el celular horizontal, las pestañas no quedan fijas.

## Caja: «a nombre de» y comprobante de transferencia

- **2026-11-11 · «A nombre de» para consumidor final** (`Invoice.aNombreDe`): sale en el
  comprobante y en la lista, pero el cliente para el SRI sigue siendo «CONSUMIDOR FINAL».
- **Titular y foto del comprobante en transferencias** (`Payment.payerName`, `proofMediaId`). La
  foto se toma con la cámara del celular, se achica en el dispositivo (lado mayor 1600 px, JPEG)
  y se guarda como foto **privada** (`MediaFile.kind = COMPROBANTE`): no sale por la ruta pública
  de fotos, solo caja y dueño del mismo restaurante la ven, y se sirve con `no-store`.

## Estilos de la carta QR

- **2026-11-11 · 4 estilos** (Noche, Claro, Rústico, Elegante) + color de la marca + logo
  (`Restaurant.cartaStyle`, `cartaColor`, `logoUrl`). La carta usa variables CSS (`--carta-*`,
  colores Tailwind `carta-*`); con un color propio, el texto encima se elige claro u oscuro según
  su luminancia para que siempre se lea. La ficha del plato a pantalla completa queda oscura en
  todos los estilos (va sobre la foto) con el color del estilo.
- Ajustes muestra los 4 estilos y una vista previa en un celular con los platos reales. Los
  carteles QR usan el mismo estilo, color y logo.

## Actualizaciones de la app y privacidad de clientes

- **2026-11-11 · La app busca versiones nuevas sola** (`apps/web/src/lib/pwaUpdate.ts`). Antes
  solo lo hacía al abrirse, y una tablet de cocina abierta todo el día seguía con la versión vieja.
  Ahora busca cada 5 minutos y al pasar a segundo plano, pero solo cuando no estorba (app en
  segundo plano, o pantalla sin tocar 90 s y nadie escribiendo). La versión nueva se aplica sola
  (`autoUpdate`); el pedido en armado y los envíos sin conexión quedan guardados.
- **Borrar los datos de un cliente** también quita, de sus transferencias, el titular y la foto del
  comprobante, y la exportación los incluye. El comprobante tributario conserva nombre y documento.
- **Fotos de comprobante sin pago** (se tomó otra, o no se cobró) se borran pasado un día, al
  subir la siguiente.
- **`AUTH_PIN_PEPPER` de ejemplo en producción**: solo avisa, no bloquea el arranque, porque
  cambiarlo exige recalcular los PIN (ver «Cambio del pepper de los PIN»). El secreto JWT de ejemplo sí bloquea.

## Servidor en la nube (Hetzner)

- **2026-11-20 · doGui pasa de la PC a un servidor** Hetzner Cloud CAX11 (Arm, 2 vCPU, 4 GB,
  Falkenstein, Alemania; ≈ USD 7,59/mes). Mismo Docker Compose en `/opt/dogui`, con el mismo `.env`
  (las claves de los PIN no cambian). El dominio y los QR no cambian: el túnel de Cloudflare ahora
  corre en el servidor y en la PC quedó desactivado (`COMPOSE_PROFILES=` vacío) para que nunca
  sirvan los dos a la vez.
- Seguridad del servidor: SSH solo con llave, cortafuegos (solo el puerto 22), fail2ban,
  actualizaciones automáticas; los puertos web solo escuchan en 127.0.0.1 (Docker se salta el
  cortafuegos, por eso `HTTP_PORT=127.0.0.1:80`).
- Respaldo diario de la base a las 03:00 (Ecuador) en `/opt/dogui-respaldos`, 14 días.
- Publicar una versión nueva: `bash scripts/publicar-servidor.sh` (envía el último commit y
  reconstruye en el servidor).

## Tienda: inventario de ropa (entrega 1)

- **2026-11-21 · Nuevo tipo de negocio `TIENDA`** (`Restaurant.businessType`, por defecto
  `RESTAURANTE`). Se elige al crear el negocio en la plataforma. Misma plataforma, mismo servidor,
  mismos usuarios con PIN, caja y comprobantes a futuro; el dueño de una tienda entra a `/tienda`
  (`homeFor()` en shared) y en Administrar solo ve Usuarios, Clientes y Ajustes.
- **Producto → variantes talla × color** (`Product`, `ProductVariant`). Los ejes se guardan en el
  producto (`sizes`, `colors`) y cada combinación es una variante con su stock, costo promedio,
  precio propio opcional, mínimo y código de barras. Quitar una talla o un color **no borra**: deja
  las variantes inactivas, porque tienen historial.
- **Código interno EAN-13 que empieza en «20»** (rango para uso interno de cada comercio, no choca
  con códigos de fábrica), correlativo por tienda (`Restaurant.barcodeSeq`). El dueño puede
  reemplazarlo por el código de fábrica; es único por tienda.
- **Kardex** (`StockMovement`): ENTRADA (con costo, recalcula el costo promedio ponderado),
  AJUSTE (con motivo obligatorio; no cambia el costo), y VENTA/DEVOLUCION para la caja. El stock
  nunca se edita sin dejar movimiento.
- Etiquetas con `jsbarcode@3.11.6` (EAN-13 o CODE128), hoja A4 imprimible.
- Siguientes entregas: venta en caja con escáner (descuenta stock), tienda online del QR
  (catálogo, pedidos, retiro o envío) y rol de vendedor.

## Tienda: venta en caja (entrega 2)

- **2026-11-22 · Ventas de mostrador** (`Sale`, `SaleItem`, `SalePayment`), aparte de las cuentas
  del restaurante (que dependen de pedidos y mesas). Comparten lo demás: la caja abierta
  (`CashSession`), la **misma numeración de comprobantes** (`Restaurant.invoiceSeq`), la validación
  de pagos (`BillingService.checkPayments`: suma exacta, vuelto, foto de transferencia) y del
  cliente (`resolveCustomer`: consumidor final con límite, cédula, RUC). El IVA se calcula con el
  mismo `calculateBill` (sin servicio).
- Cada venta descuenta el stock con un movimiento VENTA del kardex, solo si alcanza (`updateMany`
  con `stock >= cantidad`: dos cajas no venden la última prenda a la vez). `clientId` evita cobrar
  dos veces si se reintenta.
- **Anular** (solo el dueño): devuelve las prendas al stock (DEVOLUCION) y el dinero sale de la
  caja abierta (cuenta como devolución en el cierre). **Descuentos**: solo el dueño, con motivo.
- El cierre de caja suma cuentas y ventas juntas; en una tienda habla de «ventas» y «anulaciones».
- El cobro (`PaymentModal`) ahora es genérico: recibe el total y cómo registrar el cobro.
- El cajero de una tienda entra a `/tienda/vender` (ve Vender y Ventas); el dueño ve todo.

## Plataforma: pestañas por tipo de negocio y «Entrar como dueño»

- **2026-11-22 · Dos pestañas en la plataforma**: Restaurantes (cocina, mesas, carta) y Tiendas
  (inventario, ventas). El resumen habla de «negocios».
- **Entrar como dueño (soporte)**: `POST /plataforma/restaurantes/:id/entrar` emite una sesión
  normal del dueño más antiguo y activo, sin su contraseña. Salvaguardas: solo con sesión de
  plataforma; queda en el historial del negocio (`plataforma.acceso_como_dueno` con el correo del
  administrador); la sesión dura como una de PIN (horas), no como una con contraseña (días); no
  sirve con negocios suspendidos. En la app, un aviso ámbar indica el modo soporte y «Volver a la
  plataforma» cierra esa sesión. El aviso vive en `sessionStorage` (solo esa pestaña).

## Tienda online por QR (entrega 3)

- **2026-11-23 · Catálogo público** en `/t/<slug>` (sin cuenta): se activa en Tienda → «Tienda
  online». Solo tiendas activas y no suspendidas. Cada producto puede ocultarse
  (`Product.online`). El cliente no ve cantidades de stock: solo «disponible», «últimas unidades»
  o «agotado».
- **Pedido** (`StoreOrder`, `StoreOrderItem`): retiro en la tienda y/o envío con costo fijo; pago
  al recibir o por transferencia (la tienda escribe sus datos bancarios). Límites contra abuso:
  60 unidades por pedido, 3 pedidos abiertos por teléfono, 8 pedidos por minuto por IP.
  `clientId` evita pedidos duplicados al reintentar.
- **El stock se descuenta al confirmar**, no al recibir el pedido: así un pedido falso no aparta
  prendas. Confirmar crea un movimiento VENTA («Pedido web #N») solo si alcanza; cancelar un pedido
  confirmado las devuelve (DEVOLUCION).
- El cliente sigue su pedido con un enlace privado (`trackingToken`): estados, datos para
  transferir y botón de WhatsApp. La tienda gestiona los pedidos en «Pedidos web» (en vivo) y marca
  el pago a mano.
- Pendiente: pasar el pedido a la caja con comprobante; por ahora el pago web no entra en el
  cierre de caja.

## Delivery (parte 1): repartidores y zonas

- **2026-11-23 · Rol «Repartidor»** (`Role.REPARTIDOR`): entra con PIN en su celular vinculado y
  ve solo `/reparto`: sus entregas, dirección con botón de mapa (enlace de Google Maps, sin API
  de pago), llamar y WhatsApp, cuánto cobrar. Marca «Salir con el pedido» (→ ENVIADO, guarda
  `departedAt`) y «Entregado» (`deliveredAt`). Si el pedido se paga al recibir, no puede marcarlo
  entregado sin confirmar que cobró; al confirmarlo queda pagado. Solo actúa sobre pedidos
  asignados a él. Por ahora el rol se ofrece solo en tiendas (el restaurante llega en la parte 2).
- **Zonas de reparto** (`DeliveryZone`, compartidas por tiendas y restaurantes): nombre y costo.
  Con zonas, el cliente elige la suya y paga su costo; sin zonas se cobra el envío fijo de antes.
  El pedido guarda una copia del nombre de la zona, así borrarla no cambia el historial.
  Reglas del negocio: compra mínima para envío (`deliveryMinCents`) y envío gratis desde un monto
  (`deliveryFreeFromCents`). El servidor recalcula todo; el cliente solo ve el resultado.
- La caja asigna el repartidor en «Pedidos web». El cliente ve el primer nombre del repartidor
  cuando su pedido va en camino. La dirección lleva una referencia aparte («casa verde…»).
- La relación pedido → repartidor bloquea el borrado del usuario: con entregas queda «oculto» y
  se conserva quién entregó cada pedido.
- Siguientes partes: carta online del restaurante con domicilio y retiro (parte 2) y ubicación
  del repartidor en vivo en el mapa del cliente (parte 3).

## Delivery (parte 2): pedidos online del restaurante

- **2026-11-23 · Carta online** en `/pedir/<slug>` (enlace o QR del local): la misma carta del
  salón (platos, opciones, agotados, estilo y color), con carrito y datos de entrega. Domicilio
  con las zonas, el mínimo y el envío gratis de la parte 1, o retiro en el local. Se configura en
  Administración → «Pedidos online»; usa los mismos ajustes que la tienda online (un negocio es
  tienda o restaurante, nunca ambos), así que no hay columnas duplicadas.
- **Pedido web** (`WebOrder`): queda «Recibido» hasta que caja o un mesero lo acepta. Al
  aceptarlo se crea un pedido normal en una mesa interna «Para llevar» (la misma que usa caja para
  llevar): cocina, avisos, cuenta, comprobante y cierre de caja funcionan sin cambios. El estado
  «Listo» se calcula de los platos (todos listos o entregados), no se guarda.
- **El envío va en la cuenta** como una línea más («Envío a domicilio · Norte») de un plato
  interno (`systemKind = ENVIO`, en una categoría inactiva también interna) que no sale en el
  menú, la carta ni la administración. La línea nace entregada para no aparecer en cocina. Así el
  envío entra al cierre de caja, al comprobante (con IVA general) y a los reportes.
- **Total exacto**: el pedido calcula con `calculateBill` lo mismo que cobrará caja (IVA y
  servicio según el restaurante), así el cliente y el repartidor ven el monto real.
- **Repartidor**: el rol sirve ahora también en restaurantes. Ve si la comida «aún está en
  cocina» o «lista para salir». Al salir, los platos listos pasan a entregados (dejan de avisar
  al mesero). Si se paga al recibir, confirma que cobró; el pago se registra en caja cuando
  vuelve (el pedido muestra «el repartidor cobró, regístralo en caja»).
- **Cancelar**: antes de aceptar basta el motivo; después se cancelan sus platos (si la cocina ya
  empezó, solo dueño, supervisor o cajero) y se libera la mesa. Si ya se cobró, se anula en caja.
- El personal llega desde el botón «Pedidos online» del encabezado (con la cantidad de nuevos),
  visible en restaurantes con la carta online abierta o con pedidos en curso.
- Pendiente (parte 3): ubicación del repartidor en vivo en el mapa del cliente.

## Delivery (parte 3): mapa en vivo del repartidor

- **2026-11-24 · Ubicación del repartidor** (`DriverLocation`): una fila por repartidor con su
  **última** posición, sin historial. El celular la envía cada 10 s (`watchPosition`) **solo
  mientras lleva pedidos en camino**; el servidor la rechaza (y borra) si no tiene ninguno, y la
  borra al entregar el último. El cliente la ve en el mapa de su enlace privado solo con el
  pedido «En camino» y si tiene menos de 15 min (si el celular dejó de enviar, no se muestra una
  ubicación vieja como actual).
- **Pantalla encendida**: la app web no puede enviar ubicación con el celular bloqueado, así que
  mientras reparte pide `navigator.wakeLock` (pantalla encendida, como Waze) y avisa al
  repartidor que deje la pantalla abierta. Seguimiento con pantalla apagada requeriría una app
  nativa (Play Store / App Store).
- **Punto de entrega opcional**: al pedir a domicilio el cliente puede tocar «Usar mi ubicación».
  El repartidor abre «cómo llegar» al punto exacto y el mapa del cliente muestra ambos puntos.
  Borrar los datos de un cliente (privacidad) también borra ese punto.
- **Mapa**: Leaflet 1.9.4 con mapas de OpenStreetMap (gratis, con atribución). Se carga solo
  cuando el pedido va en camino. Los mosaicos se piden enviando solo el dominio como `Referer`
  (OSM lo pide), nunca el enlace privado del pedido. No se usa Google Maps API (de pago).
- **Seguridad**: `Permissions-Policy` pasa de `geolocation=()` a `geolocation=(self)` (solo
  doGui puede pedir la ubicación). `POST /delivery/location` limitado a 30 por minuto.
- La política de privacidad describe la ubicación del repartidor, el punto de entrega opcional
  y OpenStreetMap como tercero.

## Pedidos online: horario, pausa y aviso sonoro

- **2026-11-24 · Horario semanal** (`Restaurant.onlineHours`, JSON de 7 días, domingo = 0;
  null = a cualquier hora). Se calcula en la zona horaria del negocio (`timezone`). Un día que
  cierra después de medianoche (18:00 a 02:00) se escribe tal cual. Fuera de horario la carta y
  la tienda se pueden ver, pero el servidor **rechaza el pedido** (409) y dice cuándo vuelve a
  abrir («hoy a las 18:00», «el lunes a las 11:00»).
- **Pausa** (`onlinePausedUntil`): caja, meseros, supervisor y dueño la activan desde «Pedidos
  online» / «Pedidos web» por 30 min, 1 h, 2 h o «hasta que la reanude» (se guarda como 30 días
  y no se promete hora). La pausa manda sobre el horario.
- **Tiempo estimado** (`onlineEtaMin/Max`): lo ve el cliente en la cabecera («35–45 min»).
- **Aviso de pedido nuevo**: sonido de tres tonos generado con Web Audio (sin archivos), vibración
  y el número en el título de la pestaña; se repite cada 30 s mientras haya pedidos sin aceptar.
  Suena en cualquier pantalla del personal (restaurante: botón del encabezado; tienda: pestañas).
  Los navegadores solo permiten sonido después de un primer toque en la app, así que el audio se
  habilita con el primer toque o tecla.

## Caja: servicio para llevar, cobro de pedidos de tienda, efectivo de repartidores y limpieza

- **2026-11-24 · Servicio en llevar y domicilio** (`serviceOnTakeaway`, por defecto sí, como
  antes): el dueño puede no cobrarlo en pedidos «Para llevar» (incluye los pedidos online del
  restaurante). La regla está en `effectiveServiceRateBp` y la usan la cuenta, la vista previa de
  caja (`BillingOverviewDto.serviceRateBp`) y el total que ve el cliente de la carta online.
- **Cobrar en caja un pedido de la tienda online** (`POST /store-orders/:id/charge`): crea una
  venta normal (mismo correlativo de comprobantes, IVA, cierre de caja) enlazada al pedido
  (`Sale.storeOrderId`), con el envío como una línea sin prenda (`SaleItem.variantId` null,
  IVA general). No vuelve a descontar stock (se descontó al confirmar). Anular esa venta cancela
  el pedido y devuelve las prendas una sola vez. Un pedido cobrado no se cancela desde Pedidos
  web (se anula la venta). El interruptor «Pagado» se reemplazó por «Cobrar en caja».
- **El repartidor ya no marca «pagado»** en la tienda: marca que cobró (`StoreOrder.collectedAt`)
  y el pedido queda entre los pendientes hasta que caja lo registre (igual que en restaurantes).
  Los entregados sin cobrar siguen en la lista de abiertos.
- **Efectivo de repartidores en el cierre**: la caja abierta muestra cuánto cobró cada
  repartidor y aún no se registra (`CashSessionDto.driversPending`), para pedirle el dinero antes
  de cerrar.
- **Limpieza a los 60 días** (`OnlineRetentionService`): al iniciar y cada 6 horas anonimiza los
  pedidos online (restaurante y tienda) sin cambios hace más de 60 días: nombre, celular,
  correo, dirección, punto de entrega y notas. Se conservan número, fechas, productos y montos.
  Sin dependencias nuevas (temporizador simple; no corre en las pruebas).

## Tienda: pestaña «Delivery»

- **2026-11-24** · Todo el reparto en un lugar (`/tienda/delivery`, caja y dueño): tarjetas de
  por asignar, en camino, entregados hoy y efectivo por rendir; cada repartidor con su estado
  (libre, por salir, en camino), entregas de hoy, efectivo que tiene y si comparte su ubicación;
  los envíos confirmados sin repartidor para asignarlos ahí mismo; y (dueño) las zonas.
  `GET /delivery/overview` cuenta pedidos de tienda y de restaurante, así sirve también para una
  futura pestaña en restaurantes. «Hoy» es el día en la zona horaria del negocio.
- **Restaurantes** (`/delivery`, caja, meseros, supervisor y dueño): la misma vista con sus
  pedidos online; en «envíos por asignar» se ve si la comida sigue en preparación o está lista.
  Se llega desde el panel del dueño («Delivery») y desde «Pedidos online». El botón del
  encabezado de pedidos online pasó a una bolsa para no confundirlo con Delivery.

## Actualizaciones: aviso «Hay una versión nueva»

- **2026-11-24** · La app pasaba de largo las versiones nuevas: solo se aplicaban tras 90 s sin
  tocar la pantalla y buscando cada 5 min, así que quien revisaba enseguida veía la vieja. Ahora
  (`registerType: 'prompt'`) se busca al abrir, al volver a la app, al recuperar conexión y cada
  5 min; cuando hay una lista aparece **«Hay una versión nueva · Actualizar»** en cualquier
  pantalla, y además se aplica sola con la app en segundo plano o sin uso (no recarga en medio
  de un pedido). Transición: los equipos con la versión anterior abierta toman esta al cerrar la
  app por completo o recargar una vez.

## Dispositivos en Administración (tiendas y restaurantes)

- **2026-11-24** · Vincular equipos estaba solo en el panel del dueño del restaurante; una tienda
  no tiene ese panel, así que no podía vincular la caja ni el celular de un repartidor. Ahora
  está en Administración → «Dispositivos» para los dos tipos de negocio (y con acceso desde
  Usuarios). La página de vincular sugiere nombres según el negocio y vuelve a Dispositivos.

## Reporte de delivery

- **2026-11-24** · En la pestaña Delivery (solo el dueño, tienda y restaurante):
  `GET /reports/delivery?from&to` con los pedidos online del periodo (por fecha en que se
  hicieron): recibidos, entregados, cancelados, a domicilio y retiro; lo vendido (entregados) y
  lo cobrado por envíos; la parte online de lo cobrado en caja (restaurante: cuentas de pedidos
  online; tienda: ventas enlazadas a pedidos web); pedidos por día; zonas y repartidores.
  Tiempos promedio: aceptar (pedido → apertura del pedido interno) y preparar (→ último plato
  listo, sin la línea del envío) solo en restaurantes; en camino (salida → entrega) y total
  (pedido → entrega) en ambos. Se calcula en la app (volumen chico) y no en SQL.

## Tienda: cambios de talla o color

- **2026-11-24** · `POST /sales/:id/exchange` (caja y dueño). Lo devuelto vuelve al stock y vale
  como **crédito** al precio que se pagó (con el descuento proporcional de esa venta); lo nuevo
  se vende en una **venta enlazada** (`Sale.exchangeOfId`) con el crédito como descuento
  («Cambio de la venta …») y se cobra solo la diferencia. Un cambio parejo queda en $0 con su
  comprobante, sin pagos. Lo nuevo debe valer al menos lo devuelto: para devolver dinero se
  anula la venta (regla común en tiendas y evita reembolsos parciales sin nota de crédito).
- `SaleItem.returnedQty` impide devolver dos veces la misma prenda (también con dos cambios a la
  vez); el cambio guarda qué se devolvió (`exchangeReturns`) para imprimirlo y para deshacerlo.
- **Anular**: la venta original no se anula mientras tenga un cambio vigente; anular un cambio lo
  deshace (lo devuelto vuelve a la original y sale del stock; lo nuevo vuelve al stock). Anular la
  original devuelve solo lo que no se cambió.
- En pantalla: «Cambio» en el comprobante abre Vender en modo cambio (qué devuelve, qué se lleva,
  crédito y diferencia).

## Tienda: apartados con abono

- **2026-11-25** · `Layaway` (+ `LayawayItem`, `LayawayPayment`). Se crea desde Vender en modo
  apartado (`?apartado=1`): cliente, celular, fecha límite opcional y abono inicial opcional. Las
  prendas **salen del stock** al apartar (movimiento VENTA «Apartado #N»), así no se venden a
  otro.
- **Abonos**: cada uno es un `LayawayPayment` de la caja abierta y suma en el cierre como un
  cobro más. Un abono no puede cubrir el saldo: el último pago es **«Liquidar»**, que pide los
  datos del cliente y emite la **venta completa** (mismo correlativo e IVA) dada por pagada con
  los abonos (`prepaidCents`, sin pagos propios en la venta: el dinero ya se contó en su caja) y
  sin volver a descontar stock. El comprobante dice «Apartado #N: pagado con abonos».
- **Cancelar** (dueño): las prendas vuelven al stock; se elige si se devuelve lo abonado (sale de
  la caja abierta como devolución, `refundCashSessionId`) o no.
- Los apartados vencidos (pasada la fecha límite) se marcan en ámbar para llamar al cliente
  (botón de WhatsApp con el saldo).

## Tienda: rol Vendedor, tickets y ventas por vendedor

- **2026-11-25** · Rol `VENDEDOR` (solo en tiendas). Entra con PIN y ve una sola pantalla
  (`/tienda/vendedor`): el mismo Vender, sin caja ni descuentos, con **«Enviar a caja»**, que crea
  un **ticket numerado** (`SaleTicket`; no separa stock, se revisa al cobrar). Ve sus tickets del
  día y puede anular los suyos.
- **Caja**: en Vender aparece «Tickets de vendedores»; «Cobrar» carga el ticket en la venta y al
  cobrar la venta queda a nombre del vendedor (`Sale.sellerId`) y el ticket, cobrado (un ticket no
  se cobra dos veces). En una venta directa la caja puede elegir «Atendió: …».
- **Dueño**: «Ventas por vendedor» en el Resumen (`GET /reports/sellers`): ventas, prendas y monto
  por vendedor; lo vendido sin vendedor va como «Caja». Un vendedor con ventas no se borra del todo
  (queda oculto con su historial).
- Las pruebas de la plataforma ahora comparan solo los roles que les importan (cada rol nuevo ya no
  las rompe).

## Facturación electrónica directa con el SRI

- **2026-11-25 · Directo, sin intermediario** (decisión del dueño de la plataforma): doGui arma el
  XML (factura 01 y nota de crédito 04, versión 1.1.0), lo firma con XAdES-BES (RSA-SHA1, como
  pide la ficha técnica) y lo envía a los servicios «offline» del SRI. Sin pago por comprobante.
  La firma se verifica en las pruebas con una librería independiente (xml-crypto).
- **Firma del negocio** (`SriSettings`, Administración → Facturación SRI): el dueño sube su .p12 y
  su contraseña. Ambos se guardan cifrados con AES-256-GCM usando `SRI_CERT_KEY` (variable del
  servidor, aparte del .env de la base): un respaldo de la base no basta para firmar a nombre del
  negocio. Si cambia la clave, cada negocio vuelve a subir su firma. Se muestra el titular y el
  vencimiento (aviso 30 días antes).
- **Ambientes**: Apagada (el comprobante simulado de siempre), Pruebas (sin validez tributaria) y
  Producción. Para activar se exige firma vigente, RUC de 13 dígitos, razón social y dirección.
- **Emisión offline**: el cobro (restaurante y tienda) crea el `ElectronicDoc` con su clave de
  acceso de 49 dígitos **dentro de la misma transacción** (no queda una venta sin comprobante);
  `SriWorker` lo firma, lo envía y consulta la autorización en segundo plano (al cobrar y cada
  30 s). Si el SRI no responde reintenta con espera creciente (hasta 1 h); si lo devuelve o no lo
  autoriza, queda con los mensajes del SRI en «Con problemas» y el dueño puede corregir y
  reenviar. «Clave ya registrada» o «en procesamiento» pasan directo a consultar la autorización.
- **Montos**: salen tal cual se cobraron. Base, descuento e IVA de cada tarifa se reparten entre
  las líneas para que las sumas coincidan exactamente con lo cobrado; el servicio del restaurante
  va como `propina`. Partes iguales: una línea «Consumo (parte i de n)» por tarifa. Formas de
  pago: efectivo 01, tarjeta 19, transferencia 20. Consumidor final y clientes solo con teléfono
  van como 07 / 9999999999999.
- **Anulaciones**: la nota de crédito del restaurante y la anulación de una venta de tienda emiten
  la nota de crédito electrónica, solo si la factura original fue electrónica. La nota de crédito
  no incluye el servicio (el SRI no lo admite en notas de crédito).
- **Comprobante impreso (RIDE)**: «FACTURA», ambiente, clave de acceso o número de autorización.
  El dueño descarga el XML autorizado para entregarlo al cliente.
- **Pendiente conocido**: los cambios de talla en la tienda no emiten nota de crédito parcial (la
  venta nueva lleva el crédito como descuento); el envío automático del XML por correo al cliente
  todavía no existe. Probado contra el SRI de pruebas: la conexión y la respuesta funcionan; la
  validación final será con la firma y el RUC reales del primer negocio.

## Correo de contacto de privacidad

- **2026-11-25 · `doguidev@gmail.com`** (`PRIVACY_CONTACT_EMAIL`): aparece en el aviso de privacidad
  que aceptan los clientes (`/privacidad`) y en la política (`docs/legal`) para pedir, corregir o
  borrar sus datos.

## Factura electrónica por correo al cliente

- **2026-11-25 · Brevo por su API** (`BREVO_API_KEY`, `MAIL_FROM` en el servidor; vacías = apagado):
  cuando el SRI autoriza una factura o nota de crédito y el cliente dejó un correo válido, le llega
  un correo del negocio (nombre del negocio como remitente) con número, fecha, total, número de
  autorización y el XML autorizado adjunto. En pruebas el correo lo dice. Se guarda a quién y
  cuándo se envió, o el último error (`emailedAt`, `emailTo`, `emailError`).
- Un fallo del correo nunca afecta la autorización. El dueño puede enviarlo o reenviarlo desde
  Facturación SRI, también a otro correo (p. ej. si era consumidor final y lo pide después).
- Sin PDF todavía: el correo hace de resumen y el XML es el comprobante válido ante el SRI.

## RIDE en PDF

- **2026-11-25 · El PDF se arma desde el XML firmado** (`src/sri/ride.ts`, pdfkit + bwip-js), no
  desde la base: lo impreso coincide siempre con lo que recibió el SRI. Lleva los datos del
  emisor, número de autorización, ambiente, clave de acceso con código de barras (Code 128),
  comprador, detalle, subtotales por tarifa, IVA, servicio (propina), total, forma de pago e
  información adicional. En pruebas lo dice en el documento.
- Se adjunta al correo junto al XML y se descarga desde Facturación SRI («PDF»).

## Inventario de cocina (fase 1): recetas y costo por plato

- **2026-11-29 · Administración → Cocina** (solo restaurantes, solo el dueño): ingredientes
  (`Ingredient`) medidos en gramos, mililitros o unidades, con su precio por kilo, litro o unidad;
  receta por porción de cada plato (`RecipeItem`) y compras (`IngredientPurchase`).
- **Costo**: el del ingrediente es el de la **última compra** (o el que puso el dueño); se guarda
  por unidad base con fracciones (Float: son cifras de análisis, nunca de cobro). El costo del plato
  es la suma de su receta; el **% de costo de comida** se calcula sobre el precio **sin IVA**.
  Semáforo: hasta 35 % bien, 35–45 % revisar, más de 45 % alto. Se muestra la ganancia por plato y
  en los últimos 30 días (porciones no canceladas).
- Un ingrediente en una receta no se quita; con compras se archiva (queda el historial).
- **Aún no** (fases 2 y 3): descontar ingredientes al vender, existencias y aviso de faltantes,
  mermas, conteo físico y lista de compras. Las opciones con precio de un plato (extras) todavía
  no suman ingredientes.

## Inventario de cocina (fase 2): existencias y descuento al pedir

- **2026-11-29 · Interruptor por restaurante** (`Restaurant.kitchenStock`, apagado por defecto):
  así nadie ve existencias negativas antes de cargar recetas y contar. Se activa en Cocina.
- **Cuándo se descuenta**: al **enviar el plato a cocina** (pedido nuevo o nueva ronda, también
  los pedidos online aceptados), en la misma transacción. No al cobrar: la comida se gasta al
  prepararla. Cada descuento queda en el kárdex (`IngredientMovement`, tipo VENTA) enlazado al plato.
- **Cancelar**: si el plato no se empezó a preparar, vuelve exactamente lo que se descontó por él
  (DEVOLUCION), aunque la receta haya cambiado. Si ya se estaba preparando, no vuelve (se gastó).
- **Compras** suman existencia (COMPRA). **Contar** deja la existencia en lo contado y registra la
  diferencia (AJUSTE). La existencia puede quedar negativa si se vende sin registrar compras.
- **Faltantes**: mínimo por ingrediente; los que están en o bajo el mínimo salen primero y en rojo
  en Cocina, y como aviso en el Panel del dueño.
- **Aún no** (fase 3): mermas con motivo, conteo físico de todo a la vez con su diferencia en
  dinero, lista de compras por proveedor; los extras de un plato no descuentan ingredientes.

## Inventario de cocina (fase 3): mermas, conteo y lista de compras

- **2026-11-29 · Merma** con motivo (se dañó, venció, quemó, cayó, prueba o cortesía, u otro): sale
  del inventario y guarda su **valor al costo de ese momento** (`IngredientMovement.valueCents`), así
  el reporte no cambia si después sube el precio.
- **Conteo** de varios ingredientes a la vez (`KitchenCount`): guarda lo esperado y lo contado de
  cada uno, deja la existencia en lo contado (AJUSTE enlazado al conteo) y valora la diferencia;
  negativo = faltó mercadería que no se registró (porciones grandes, desperdicio o pérdidas).
- **Pérdidas del mes**: mermas y diferencias de conteo en dinero, con los ingredientes de más merma.
- **Por comprar**: lo que está en o bajo su mínimo, sugerido hasta el **doble del mínimo**,
  agrupado por el proveedor de la última compra y valorado al último precio. Se copia o se envía
  por WhatsApp (el dueño elige el contacto; doGui no guarda números de proveedores).

## Inventario de cocina: receta de las opciones (extras y guarniciones)

- **2026-11-29 · Receta por opción** (`OptionRecipeItem`): cada opción de un plato («+ huevo»,
  «guarnición: papas») puede tener sus ingredientes, por el id de la opción en `Dish.optionGroups`
  (estable: el editor lo crea una vez y se copia al pedido).
- **Al pedir** se descuenta la receta del plato más la de cada opción elegida, en un solo movimiento
  por ingrediente y plato del pedido (así cancelar devuelve todo junto).
- **Costo por plato** muestra cada opción con su costo y, si suma al precio, cuánto deja (sobre su
  precio sin IVA). El costo base del plato no incluye opciones: dependen de lo que elija el cliente.

## Panel del dueño: reporte de cocina

- **2026-11-29 · Pestaña «Cocina» en el Panel** (`GET /reports/kitchen`, mismo periodo que Ventas):
  costo de comida (%), ganancia sobre ingredientes, compras y pérdidas (mermas y faltantes de los
  conteos), los platos que más ganancia dejaron y los de costo más alto.
- **Cálculo**: platos de pedidos **cerrados** del periodo (mismo criterio que «platos más
  vendidos»), precio sin IVA con sus extras y antes de descuentos de la cuenta; costo = receta del
  plato + receta de las opciones elegidas, al **precio actual** de cada ingrediente (es una
  estimación: no guarda el costo del día de la venta).
- **Cobertura**: qué % de las ventas tiene receta, y qué platos se vendieron sin receta, con un
  enlace para completarlas (sin receta no entran al % de costo).

## Revisión general (2026-11-29)

- **Servidor**: SSH solo con llave, cortafuegos (solo SSH; la web entra por el túnel), fail2ban y
  actualizaciones automáticas activos. El disco estaba al 82 % por 24 GB de caché de compilación
  de Docker: se limpió (32 %) y `publicar-servidor.sh` ahora deja solo 5 GB después de cada build.
- **Registros**: se perdían al recrear el contenedor en cada publicación; ahora el script los
  guarda antes en `/var/log/dogui/api-*.log` (últimos 30).
- **Respaldos**: el diario se restauró en una base temporal y coincide con la real.
- **HTTPS**: `http://app.doguirest.com.co` respondía sin cifrar; ahora redirige a https (308,
  según `X-Forwarded-Proto` de Cloudflare) y se envía HSTS (un año).
- **Dependencias**: de 50 avisos a 4. Se actualizaron node-forge (firmas .p12) y xmldom (PDF), y
  multer (subidas) por `pnpm.overrides`. Quedan internos de la CLI de Prisma (deepmerge-ts, effect,
  sin entrada de usuarios) y react-router 6 (avisos de redirección con URLs del usuario, que doGui
  no usa; el arreglo exige la versión 7).
- **Aislamiento**: todas las consultas SQL manuales filtran por negocio en cada tabla.
- **Velocidad**: el paquete inicial de la web bajó de 833 KB a 263 KB (85 KB comprimido): cada
  pantalla se descarga al abrirla (`React.lazy`); el service worker igual las guarda para usar sin
  conexión. Índice nuevo `orders(restaurantId, closedAt)` para los reportes por fecha de cierre.
- **Error corregido**: `/privacidad` (el aviso que el cliente acepta al pedir online) daba «Página
  no encontrada» fuera de la carta QR.
- **Reinicio del servidor**: hecho el 2026-11-30 a las 04:00 (Ecuador); todo volvió solo.

## Cambio del pepper de los PIN sin volver a registrarlos

- **2026-11-30 · `AUTH_PIN_PEPPER` se cambia sin que nadie vuelva a crear su PIN.** El PIN tiene
  4 dígitos y el servidor conoce el pepper anterior: `admin/rotar-pepper.ts` prueba 0000–9999
  hasta dar con el PIN de cada `pinLookup` y lo recalcula con el pepper nuevo, en una sola
  transacción. `pinHash` (bcrypt) no depende del pepper y no cambia; las sesiones abiertas siguen.
  Un `pinLookup` que no corresponde a ningún PIN (nadie podía entrar con él) se borra junto con el
  PIN, para que el dueño asigne uno.
- **`scripts/rotar-pepper-servidor.sh`** corre en el servidor: respaldo de la base y del `.env`,
  recalcula los PIN, guarda el pepper nuevo (generado allí con `openssl`, nunca sale ni se anota en
  el registro) y reinicia la API. Si la API no vuelve, restaura el `.env` y recalcula al revés.
- **Programado** con `at` para el 2026-12-01 08:20 UTC (03:20 Ecuador), después del respaldo
  diario de las 08:00. Durante unos 30 s los PIN no funcionan (entre el recálculo y el reinicio).

## Suscripciones a doGui (venta del sistema)

- **2026-11-30 · Precio: $20 + IVA al mes o $200 + IVA al año, 15 días de prueba** (plan
  comercial con el dueño de doGui). Constantes en `packages/shared/src/subscription.ts`; las
  comisiones de vendedores se calculan sobre el precio sin IVA (pieza siguiente).
- **Modelo**: `Restaurant.plan` (PRUEBA | MENSUAL | ANUAL), `paidUntil` y `reminderSentFor`; tabla
  `subscription_payments` (un registro por pago, con base, IVA, total y período que cubre).
  **`plan` null = sin plan**: los negocios que ya usaban doGui no se cobran ni se suspenden solos
  hasta que el administrador les registre un pago o les ponga vencimiento.
- **Prueba**: todo negocio creado desde la plataforma empieza en PRUEBA por 15 días. Los creados
  por consola (`crear-restaurante`) quedan sin plan.
- **Pago**: lo registra el administrador (transferencia, efectivo…). Suma un mes o un año desde
  el vencimiento actual si aún no pasó (no se pierden días de prueba ni pagos adelantados), si no
  desde hoy. El mes se cuenta en la fecha de Ecuador (un pago del 30/11 a las 21:00 vence el 30/12).
- **Vencimiento**: un proceso cada 30 min suspende los negocios con plan cuyo `paidUntil` pasó,
  con el motivo fijo «Plan vencido sin pago». Registrar el pago (o poner una fecha futura) los
  reactiva solos; «Reactivar» a mano se niega mientras sigan vencidos, porque el proceso los
  volvería a suspender.
- **Avisos**: correo a los dueños 5 días antes (una vez por vencimiento; sin Brevo configurado
  solo se marca), y en la app una franja en la pantalla de inicio del dueño: días de prueba que
  quedan o «tu plan vence en N días». Solo en su inicio, para no estorbar en caja o mesas.
- **Panel de la plataforma**: «Ingreso mensual» (planes pagados al día, sin IVA, el anual como
  1/12), cuántos en prueba, por vencer y vencidos; en cada negocio su plan y vencimiento, y la
  ventana «Suscripción» (registrar pago, cambiar vencimiento, quitar plan, historial de pagos).
- **Pendiente**: reporte de comisiones y factura electrónica automática de cada pago (piezas 3 y 4
  del plan comercial).

## Vendedores con código

- **2026-11-30 · Tabla `sellers`** (de la plataforma, no de un negocio) y `Restaurant.sellerId`.
  Cada vendedor tiene un código único: hasta 3 letras del nombre + 3 al azar (p. ej. ANADQT), con
  un alfabeto sin 0/O ni 1/I/L para que no se confundan al dictarlo.
- **Asignación**: al crear un negocio desde la plataforma se elige quién lo vendió; se puede cambiar
  o quitar después (ventana «Suscripción» → Vendedor) y cada cambio queda en el historial del
  negocio (`plataforma.vendedor_asignado`). Sin vendedor = sin comisión.
- **No se borran**: se desactivan. Un vendedor inactivo no recibe negocios nuevos, pero los que
  vendió siguen a su nombre (sus comisiones los necesitan).
- **Pestaña «Vendedores»** en la plataforma: código (con botón copiar), datos de contacto y sus
  números: negocios, en prueba, pagando y cuánto suman al mes.
- **Fuera por ahora**: un enlace público de registro con el código del vendedor. Crear negocios
  sin el administrador abre la puerta a registros falsos; se decide aparte.

## Comisiones de los vendedores

- **2026-12-01 · Reglas (opción A del plan comercial)** en `commissionFor` (shared): primer pago
  del negocio = venta, $10 si es mensual y $30 si es anual ($10 + 10 % de $200); después, $2 por
  cada mes pagado dentro de los primeros 12 meses pagados (un anual a mitad de año paga los meses
  que falten hasta el 12); desde el mes 13, nada. Un mes sin pago no cuenta: la cuenta sigue
  cuando vuelve a pagar. Sobre el precio sin IVA.
- **Se fija al registrar el pago**: `subscription_payments` guarda `sellerId`, `commissionKind` y
  `commissionCents`. Cambiar el vendedor de un negocio no reescribe lo ya ganado; lo siguiente va
  al nuevo.
- **Reporte mensual** (pestaña Vendedores → Comisiones): pagos de clientes registrados en ese mes
  (hora de Ecuador), por vendedor, con detalle. «Marcar como pagado» crea un `seller_payouts` por
  lo pendiente; si después entra otro pago ese mes, vuelve a quedar pendiente la diferencia.
- **Sin devoluciones todavía**: el contrato descuenta la comisión si el cliente pide la devolución
  de su primer pago, pero doGui aún no registra devoluciones de suscripción; se hace a mano.

## Diseño: más sobrio y elegante (auditoría Impeccable)

- **2026-12-01 · Letra Geist en la app; Nunito solo en el logo.** Geist es variable (100–900),
  va dentro de la app (46 KB, funciona sin conexión). Elegida por el dueño; el detector de la skill
  la marca como «muy usada», aviso aceptado.
- **Pesos un escalón más livianos** (en `tailwind.config.js`): semibold = 500, bold = 600,
  extrabold = 650. La app tenía unas 620 negritas contra 11 textos normales.
- **Grafito cálido** en lugar del gris azulado (se redefine `slate`): el gris secundario pasa de
  3,75:1 a 5:1 sobre las tarjetas (WCAG AA). Verde de «Listo» más profundo: texto blanco a 5,5:1.
- **El naranja solo para la acción principal.** La opción elegida (pestañas, filtros, modo de
  cobro, categorías) usa `btn-selected`, claro y neutro; «Inicio» del encabezado y la elección de
  estación pasan a neutros; los precios de la carta del mesero dejan de ser naranja.
- **Estados más calmos**: mesas ocupadas/por cobrar y «Listos para llevar» con borde fino y fondo
  suave; títulos de caja neutros con un punto de color. En cocina «Preparar» es claro y neutro,
  el reloj usa la letra de la app (no monoespaciada) y «En preparación» pasa a «Preparando».
- **Celular**: el logo se oculta y el título usa hasta dos líneas, para que siempre se vea la
  mesa («Mesa 3 · agregar a #7»).
- **Tienda y administración (mismo criterio)**: interruptores «Activo/Disponible/Visible» en verde
  suave con punto en lugar de bloque verde sólido (en listas se repetían mucho); «Agregar» al
  escanear, «Liquidar» de cada apartado y «Cobrar» de los tickets de vendedores pasan a neutros
  (queda un solo naranja por pantalla); categoría elegida del menú y ambiente elegido del SRI en
  neutro; barras de pestañas sin barra de desplazamiento visible (ya tienen la flecha); botón de
  archivo .p12 con el estilo de la app; en celular el encabezado aprieta su espaciado para que
  quepa «Administración».
- **Pantalla de ingreso con los colores de la app**: dejó el fondo blanco, el azul marino #0b2a57
  y el naranja #ef6210 propios; ahora es grafito con el naranja de la marca solo en «Ingresar» y en
  los íconos. El nombre «doGui» usa una versión clara del logo (`dogui-nombre-claro.svg`, la G
  naranja intacta); el original sigue para fondos claros.
- **Sin «(s)» en los textos**: `plural(n, singular, plural)` pasa a `@dogui/shared` y la usan la web
  y la API («1 plato», «3 platos»; «Hay 1 cuenta generada… Cóbrala»). Unos 25 textos corregidos.

## Factura automática de las suscripciones

- **2026-12-02 · doGui factura como un negocio más.** En la plataforma se elige qué cuenta de
  negocio es «doGui» (`platform_config.issuerRestaurantId`): su RUC, razón social, dirección, firma
  .p12 y ambiente se configuran en su propia Administración → Ajustes y SRI. Así se reusa todo el
  camino del SRI (firma, envío, autorización, reintentos, PDF y correo) sin duplicarlo.
- **Cada pago registrado emite su factura** (`electronic_docs.subscriptionPaymentId`) con la
  numeración de la cuenta de doGui. Comprador fijado al registrar el pago: el RUC del negocio (o su
  cédula), si no consumidor final, que el SRI solo acepta hasta $50 (el anual de $230 pide el RUC).
  Línea «Suscripción doGui, plan mensual (del … al …)», precio con IVA 15 % incluido.
- **El pago nunca depende de la factura**: si no hay emisor, le falta la firma o el comprador no
  tiene RUC, el pago queda registrado y la plataforma dice por qué no se facturó; «Emitir factura»
  la emite después con los datos actuales del negocio.
- La factura aparece en el historial de pagos (número, estado, PDF) y entre los comprobantes de la
  cuenta de doGui; al autorizarse, el PDF y el XML llegan al correo del dueño.
- **Ícono del logo con fondo negro** en las pantallas oscuras (ingreso, encabezado, carga y
  plataforma): `dogui-icono-oscuro.svg`, con la D y la G en gris claro (el azul marino no se vería
  sobre negro) y el naranja intacto. El original de fondo blanco queda para los íconos de la app
  y fondos claros.

## Delivery sin repartidor: «Lo llevo yo»

- **2026-12-02 · Quien atiende puede llevar el pedido.** En Delivery, Pedidos web (tienda) y
  Pedidos online (restaurante), la lista de repartidor ofrece «Lo llevo yo»: el dueño, la caja o
  el mesero se asignan el envío a sí mismos aunque no haya repartidores creados. Asignárselo a
  otro usuario que no sea repartidor sigue sin poderse.
- Quien se lo asignó ve el aviso «Llevas N pedidos» y entra a **Mis entregas** (`/reparto`, ahora
  también para caja y mesero) para salir, compartir su ubicación con el cliente, cobrar y marcar
  entregado. Cada uno solo ve y mueve sus propias entregas; el dueño, todas.
- En el resumen de Delivery aparece en la lista de repartidores mientras lleve pedidos, con su
  efectivo por rendir en caja como cualquier repartidor.

## La tienda online usa el estilo de la carta QR

- **2026-12-03 · Un solo estilo para lo que ve el cliente.** La tienda online (`/t/:slug`) y el
  seguimiento del pedido ya no tienen colores fijos (blanco y azul): usan el estilo que el dueño
  elige en Ajustes → Estilo de la carta QR (Noche, Claro, Rústico, Elegante, Dorado, Mármol, Cobre),
  con el color de su marca y su logo, igual que la carta del restaurante. La API los envía en
  `PublicStoreDto.style` y `PublicStoreOrderDto.store.style/color`.
- Las casillas y opciones toman el color del estilo y los estilos claros usan controles claros del
  navegador. El aviso de privacidad dice «la tienda» en la tienda online.

## Estilo de las pantallas del personal y color de la marca

- **2026-12-03 · El dueño elige cómo se ve doGui para su equipo.** En Ajustes → «Estilo de las
  pantallas» hay 7 estilos oscuros (Grafito, Noche, Pizarra, Bosque, Café, Vino, Morado) y la
  opción «Usar el color de mi marca en botones y acentos» (toma el color elegido en el estilo de
  la carta / tienda online). Se guarda en `restaurants.appTheme` y `appBrand` y llega a todo el
  personal en la sesión (`RestaurantSummary.appTheme/brandColor`); al guardar se aplica en vivo
  en todos los equipos.
- **Cómo funciona**: los grises (`slate`) y el naranja (`brand`) de Tailwind pasan a variables CSS
  (`--gray-*`, `--brand-*`); `appThemeVars` (shared) las calcula. Todos los estilos tienen la misma
  luminancia por paso que Grafito, así el contraste no cambia (texto secundario > 5:1). Con el color
  de la marca, `brandShades` aclara u oscurece lo justo: botones con texto blanco ≥ 4,6:1 y textos
  de acento ≥ 5:1 sobre las tarjetas, aunque el color elegido sea muy claro u oscuro.
- Solo estilos oscuros: un estilo claro exigiría revisar cada pantalla (avisos ámbar, verdes, rojos
  pensados para fondo oscuro). El equipo recuerda el último estilo para que el ingreso con PIN ya
  salga con los colores del negocio.

## Logo del negocio al centro de los QR

- **2026-12-03** · Los carteles QR de las mesas y el QR de la tienda online llevan el logo del
  negocio (Ajustes) al centro, sobre un recuadro blanco (`QrWithLogo`). Para que se sigan leyendo,
  los QR pasan a corrección de errores alta (nivel H, recupera hasta 30 %) y el logo ocupa el 22 %
  del ancho (cerca del 7 % de los módulos). Sin logo, el QR sale igual que antes.

## Comprobante de transferencia en los pedidos online

- **2026-12-03** · Si el cliente eligió pagar por transferencia, en la página de seguimiento de su
  pedido (tienda online y pedidos web del restaurante) ve los datos bancarios y el botón «Adjuntar
  foto del comprobante». Sin cuenta: basta el enlace privado del pedido
  (`POST …/pedido/:token/comprobante`, máx. 6 por minuto). Puede cambiar la foto mientras el pedido
  siga abierto; no se adjunta si ya está pagado, entregado o cancelado (409) ni si paga al recibir (400).
- La foto se achica en el celular, se revisa que sea una imagen de verdad y se guarda **privada**
  (`MediaFile` tipo `COMPROBANTE`, igual que los comprobantes de cobro): solo caja y dueño la ven
  (`/api/media/comprobantes/:id`, sin caché). Al cambiarla se borra la anterior; al anonimizar al
  cliente también se borran.
- El negocio ve el aviso «El cliente adjuntó el comprobante… Revisa en tu banco que llegó antes de
  confirmar» y el enlace «Ver comprobante». La foto no confirma el pago sola: una imagen se puede
  falsificar, así que la decisión sigue siendo del negocio.

## «Juega mientras esperas»: juego de memoria en la carta

- **2026-12-03** · La carta QR de la mesa y el seguimiento de los pedidos online del restaurante
  muestran «Juega mientras esperas»: un juego de memoria de 12 cartas (6 parejas, 3 × 4, entra en
  cualquier celular sin desplazar) con las fotos de los platos disponibles del negocio. Si hay menos
  de 6 fotos, se completa con dibujos de comida. Se pinta con el estilo, el color y el logo de la
  carta (el reverso de cada carta lleva el logo).
- Todo pasa en el celular: no envía nada ni pide datos. El récord (movimientos y tiempo) se guarda
  en el equipo por negocio. El código del juego se descarga solo si el cliente lo abre.
- El dueño lo apaga en Ajustes → «Juego mientras esperan» (`restaurants.cartaGame`, encendido por
  defecto). Se eligió memoria y no un juego de baraja (como el Cuarenta) porque se entiende sin
  reglas, dura 1–2 minutos y se juega con una mano.

## Las páginas del cliente se actualizan enseguida

- **2026-12-03** · Un celular que ya había abierto una carta QR seguía mostrando la versión
  guardada (sin el juego) hasta pasar 90 s sin tocar la pantalla. En las páginas del cliente
  (`/m/…`, `/t/…`, `/pedir/…`) la versión nueva ahora se aplica apenas llega, salvo mientras
  escribe; el carrito queda guardado en el equipo. Las pantallas del personal siguen esperando un
  momento sin uso para no recargar en medio de un pedido.

## Tienda: sin opciones ni textos de cocina

- **2026-12-03** · En una tienda, Ajustes ya no muestra lo que es solo de restaurante: cargo por
  servicio (las ventas de tienda nunca lo cobran), carta QR de las mesas, indicaciones para la
  cocina, juego de la espera ni alerta en cocina. Los textos dicen «Datos de la tienda», «Cada
  producto puede tener otra tarifa», «Logo de la tienda».
- El estilo de la tienda online se muestra como tienda: las muestras dicen «Tienda», cada estilo
  tiene una descripción para comercios (`storeDescription`) y la vista previa del celular muestra
  «Tienda online» con los productos publicados, no «Mesa 4» ni platos.
- Al abrir el QR, la pantalla de carga dice «Cargando la tienda…» en la tienda online y «Abriendo
  la carta…» en la carta del restaurante. También se ajustaron Clientes y Vincular dispositivo.

## Entrada de mercadería: «Buscar» siempre responde

- **2026-12-03** · El botón «Buscar» solo hacía algo con un código exacto o con un único
  resultado; con el campo vacío, con varios productos o con otro producto abierto no pasaba nada.
  Ahora siempre responde: vacío → pide escribir o escanear; varios → cierra el producto abierto,
  muestra la lista y dice «Encontramos N productos: toca el que vas a ingresar»; ninguno → avisa.

## Tienda: escanear con la cámara del celular

- **2026-12-04** · Vender y Entrada de mercadería tenían solo el campo para un lector USB (escribe
  el código y presiona Enter): desde un celular no había cómo escanear. Ahora hay un botón
  «Cámara» que abre la cámara trasera, lee el código de la etiqueta (EAN-13 o Code 128, y los
  que traen las prendas) y lo agrega solo, como el lector USB.
- Usa el lector de códigos del propio navegador (`BarcodeDetector`) si lo trae (Chrome de
  Android). Si no (iPhone, computadores), usa la librería `barcode-detector` con el motor ZXing
  en WebAssembly (`zxing-wasm`). El motor (~950 KB, 410 KB comprimido) se sirve desde doGui, no
  desde un CDN, y solo se descarga al abrir la cámara. Para que corra, la política de seguridad
  permite `'wasm-unsafe-eval'` (solo WebAssembly, no `eval` de JavaScript).
- El servidor bloqueaba la cámara para toda la app (`Permissions-Policy: camera=()`): ahora
  `camera=(self)`, solo doGui puede pedirla y el navegador pregunta al usuario.
- En Vender, «Agregar» con el campo vacío o con varias prendas ahora explica qué hacer.

## Tienda online: apartar desde la web

- **2026-12-04** · En la tienda online, el carrito tiene un segundo botón «Apartar · te lo guardan
  N días · pagas al retirar». El cliente deja nombre, celular y una nota (sin dirección ni pago) y
  ve su apartado en un enlace privado (`/t/<slug>/apartado/<token>`): recibido → apartado (hasta
  tal fecha, saldo a pagar) → retirado, o rechazado con el motivo.
- La solicitud llega al instante a la app: «Apartados → Por confirmar · tienda online», número en
  la pestaña y el mismo aviso sonoro de los pedidos web (evento `layaways.changed`). Muestra el
  stock actual de cada prenda; «Confirmar apartado» se bloquea si no alcanza.
- **No se reserva stock desde internet**: la solicitud vive en su propia tabla
  (`layaway_requests`, con las prendas copiadas en JSON) y no toca el inventario. Al confirmar se
  crea el apartado normal con quien confirma (el apartado y los movimientos de stock exigen un
  usuario del personal), sin abono, con fecha límite hoy + los días de la tienda. El `clientId`
  del apartado es el id de la solicitud: confirmar dos veces no crea dos apartados. Así nadie
  bloquea prendas sin que la tienda lo revise.
- Límites como los pedidos web: tienda abierta (horario y pausa), hasta 60 prendas, 2 solicitudes
  sin confirmar por celular, aceptar el aviso de privacidad, 8 por minuto por IP.
- Ajuste del dueño en «Tienda online»: «Apartar desde la tienda online» (encendido por defecto) y
  «Días que guardas las prendas» (1 a 30, por defecto 3).
- Privacidad: las solicitudes se anonimizan con los pedidos online (por antigüedad y a pedido del
  cliente por su celular). El apartado creado queda como registro de la tienda, igual que los
  apartados hechos en caja.
- De paso: los campos de minutos del tiempo estimado filtraban la letra «D» en lugar de los
  caracteres que no son dígitos.

## Pantallas del cliente: repaso de usabilidad (UI UX Pro Max)

Repaso de la carta QR, los pedidos online, la tienda online y sus seguimientos con las reglas de
la skill UI UX Pro Max (accesibilidad, toque, tipografía, iconos). Se conservan los estilos de
carta; solo cambian detalles que molestan en el celular:

- **Toques de 44 px como mínimo**: las pestañas de categorías, las opciones del plato y las de
  talla/color de la tienda pasaron de 40 a 44 px de alto.
- **Respuesta inmediata al tocar**: `touch-action: manipulation` en botones, enlaces, etiquetas y
  listas, para que el celular no espere un posible doble toque.
- **Alto real de la pantalla**: `min-h-dvh` en lugar de `min-h-screen`, que en celulares queda
  más alto que lo visible cuando aparece la barra del navegador.
- **Sin emojis como iconos**: el aviso «va en camino» usa el icono de moto (lucide `Bike`) en lugar
  de 🛵, que cambia de dibujo según el celular. Los dibujos del juego de memoria siguen siendo
  emojis porque son el contenido del juego, no iconos.
- **Texto de 12 px como mínimo**: la etiqueta «¡Últimas!» de las tallas subió de 10 a 12 px.
- Ya cumplían: campos de 16 px y 48 px de alto (sin zoom en iPhone), iconos decorativos con
  `aria-hidden`, botones de solo icono con `aria-label`, foco visible y movimiento reducido.

## Pantallas internas: repaso de usabilidad (UI UX Pro Max)

Segunda pasada de la skill, ahora sobre las pantallas del personal (panel, administración,
mesero, cocina, caja, reparto y tienda). Se recorrieron 37 pantallas a 375 px midiendo botones
pequeños, botones sin nombre, campos sin etiqueta y texto de menos de 12 px. La base ya cumplía
(`.btn` de 48 px, campos con etiqueta, iconos con `aria-hidden`); se corrigió lo que se salía:

- **Botones achicados con `min-h-0`** subieron a 44 px: los − / + del carrito del vendedor y de
  las devoluciones (medían unos 26 px y se usan en cada venta), los atajos de tallas del producto,
  «Receta» en Cocina y «Copiar» la contraseña en la plataforma.
- **Botones de solo icono** «Quitar talla/color» y «Quitar producto» del carrito: área de 44 px.
- **Mapa en vivo**: el repartidor y la entrega son iconos SVG (moto y casa) en vez de emojis.
- **Gráficos**: las cifras de los ejes pasaron de 11 a 12 px.
- `min-h-dvh` en lugar de `min-h-screen` en el resto de la app.
- Se dejan como están, a propósito: los comprobantes de 80 mm (letra de impresora térmica), las
  miniaturas de los selectores de estilo (son una vista reducida) y los enlaces dentro de una
  frase (la norma los exceptúa del tamaño mínimo).

## Tienda: varias fotos por producto

El dueño puede subir hasta 6 fotos por producto: la principal y 5 más. La tienda online las
muestra en la ficha como una galería que se desliza con el dedo.

- **La principal sigue en `products.photoUrl`** y las demás van en `products.extraPhotos`
  (`TEXT[]`, en orden). Así la lista de productos, la caja, las etiquetas y el resto de la app
  siguen usando una sola foto sin cambios; solo la ficha de la tienda online usa todas.
- En el formulario: «Más fotos» permite elegir varias a la vez de la galería (se achican y suben
  una por una, como la principal), quitarlas o pasar una a principal con la estrella (la principal
  anterior queda entre las demás).
- La API valida cada foto igual que la principal (subida a doGui o enlace https) y acepta hasta
  `MAX_PRODUCT_EXTRA_PHOTOS` = 5. Si un producto no tiene principal, la tienda online usa la
  primera de las demás como portada.
- Galería de la ficha: scroll horizontal con imán (`snap-x`), flechas de 44 px, puntos que indican
  la foto y un aviso «Foto N de M» para lectores de pantalla; respeta el movimiento reducido. De
  paso, el botón «Cerrar» de la ficha pasó de 36 a 44 px.

## Administración: portada en cuadrícula de tarjetas

Al entrar a «Administración» (`/admin`) ya no se abre directo el Menú: se ve una cuadrícula con
una tarjeta por sección (ícono, nombre y una línea de qué hay adentro). Antes las 10 secciones
eran una fila de botones que se deslizaba de lado y en el celular casi todas quedaban ocultas.

- Celular: 2 columnas con la tarjeta en vertical. Tablet: 2 columnas y computadora: 3, con el
  ícono al lado del texto y una flecha.
- La tienda ve solo sus 5 secciones (sin Menú, Estaciones, Mesas, Cocina ni Pedidos online).
- Dentro de una sección sigue la fila de botones para saltar entre secciones, con «Todo» para
  volver a la cuadrícula, y se desliza sola para dejar a la vista la sección abierta.
- «Administrar» del panel del dueño ahora lleva a la cuadrícula. Los enlaces directos a una
  sección (por ejemplo `/admin/cocina` desde la alerta de existencias) no cambian.

## Estilo de pantallas «Blanco»

Nuevo estilo claro para las pantallas del personal (restaurante y tienda): fondo claro, tarjetas
blancas y texto oscuro. Se elige en Ajustes → Estilo de las pantallas, junto a los 7 oscuros.

- **Escala de grises al revés**: la app pinta todo con `slate-*`, que sale de variables por
  estilo. En «Blanco» la escala se da vuelta (100 = texto, 900 = tarjetas, 950 = fondo), así casi
  toda la app queda clara sin tocar cada pantalla. `html[data-tema]` y `color-scheme` indican si
  el estilo es claro, para los controles nativos (listas, calendario).
- **Color de la marca**: en claro, los tonos que la app usa como texto o borde (50–500) se
  oscurecen hasta leerse sobre blanco; el naranja de doGui se calcula igual.
- **Colores de estado** (rojo, verde, ámbar…): estaban pensados para fondo oscuro (texto rojo-300,
  fondos rojo-950). `scripts/tema-claro.mjs` lee las clases que usa la app y genera
  `src/tema-claro.css` con sus equivalentes para fondo claro (texto 700/800, fondos 50/100,
  bordes 300). Al agregar colores nuevos hay que volver a correrlo. El texto claro sobre un botón
  sólido de su mismo color no se toca, y la carta y la tienda online (`.carta-page`) tampoco.
- Lo que tenía blanco o negro fijo y se invertía: carteles QR, etiquetas de precio, QR de la
  tienda, política de privacidad y seguimiento del pedido usan grises fijos (`zinc`); «Agotado»
  en la tienda online usa negro translúcido; los avisos de cocina usan el texto del estilo.
- Revisado con un control automático de contraste (4,5:1) en todas las pantallas del
  restaurante y de la tienda.

## Avisos push al celular

Los avisos llegan al celular aunque doGui esté cerrado o la pantalla bloqueada (Web Push con
claves VAPID; librería `web-push` en la API).

- **Qué se avisa**: pedido nuevo o ronda nueva → personal de cocina; plato listo → el mesero
  que tomó el pedido; pedido online nuevo (carta y tienda online) → dueño y caja. Al tocar el
  aviso se abre la pantalla correspondiente.
- **Una suscripción por navegador** (`push_subscriptions`, por `endpoint`), a nombre de quien
  tiene la sesión abierta y con su rol. En un dispositivo compartido pasa a la persona que entra
  con su PIN; al cerrar sesión se borra la fila de esa persona. Desvincular el dispositivo,
  desactivar al usuario o detectar un token robado borra sus suscripciones.
- **Se activa con «Activar avisos»** (meseros, cocina, pedidos online y la portada de
  Administración): pide el permiso, desbloquea el sonido y suscribe el celular. Con el permiso
  ya dado, la suscripción se renueva sola al iniciar sesión.
- **Sin aviso doble**: si doGui está abierto y a la vista, el service worker no muestra la
  notificación (ya hay aviso en pantalla con sonido). El aviso de plato listo usa la misma
  etiqueta que la notificación local, así que si llegan los dos se ve uno solo.
- **Envíos en segundo plano**: no frenan la operación; un navegador que ya no existe
  (404/410) se borra. Los avisos caducan a los 10 minutos.
- **iPhone**: solo con la app instalada en la pantalla de inicio (iOS 16.4 o más nuevo).
- **Servidor**: `scripts/configurar-avisos.sh` genera las claves una vez y las guarda en `.env`.
  Sin claves, la función queda apagada. Si las claves cambian, cada celular debe volver a
  activar los avisos.
- El manejador está en `public/push-sw.js`, cargado por el service worker de Workbox con
  `importScripts`. Caddy no lo guarda en caché, igual que `sw.js`.

## Numeración de comprobantes por local

- **Facturación SRI → Numeración de comprobantes**: el dueño elige el establecimiento y el punto
  de emisión que el SRI le asignó a ese local, y desde qué número siguen la factura y la nota
  de crédito (para quien ya facturaba con otro sistema). Antes todos los negocios quedaban fijos
  en 001-001, y dos locales del mismo RUC habrían emitido números repetidos que el SRI rechaza.
- **Controles**: tres dígitos distintos de 000; otro negocio de la plataforma con el mismo RUC no
  puede usar la misma serie (409); el próximo número no puede ser uno ya usado en esa serie
  (facturas, ventas de tienda, notas de crédito y comprobantes electrónicos con ese prefijo).
- La misma serie numera ventas de tienda y comprobantes simulados, como antes.

## Un dueño con varios locales

- **Cuenta de dueño (`accounts`)**: el correo y la contraseña pasan de `users` a una cuenta. En
  cada local el dueño sigue teniendo su propio `User` (rol DUENO, con su PIN), unido a la cuenta
  por `accountId` (`@@unique([accountId, restaurantId])`). Así las ~30 tablas que apuntan a
  `User` no cambian. La migración crea una cuenta por cada usuario que tenía correo (no une
  cuentas): un dueño que hoy tiene dos negocios con correos distintos sigue con dos cuentas
  hasta que la plataforma cree el segundo local con su correo.
- **Cada token es de UN local**: el JWT sigue llevando un solo `rid`, así que el filtro por
  restaurante (`tenancy/`) no cambia. Se agrega `aid` (cuenta) solo a las sesiones abiertas con
  correo y contraseña; las de PIN y las de «entrar como dueño» desde la plataforma no lo llevan
  y no pueden cambiar de local ni ver el consolidado. `refresh_tokens.accountId` lo conserva al
  renovar.
- **Ingreso**: `POST /auth/login` abre el local pedido (`restaurantId`) o el último usado
  (`accounts.lastRestaurantId`), saltando los suspendidos, y devuelve la lista `locales`. Con
  más de un local la web lleva a «Mis locales» para elegir.
- **Cambio de local**: `POST /auth/switch { restaurantId, refreshToken }` comprueba en la base
  que la cuenta tenga un dueño activo en ese local y que no esté suspendido, cierra el refresh
  de esta sesión (debe ser el suyo) y emite tokens del `User` de ese local. La web recarga la
  app en el inicio del local nuevo (tiempo real, cola sin conexión y cachés arrancan limpios) y
  apaga los avisos push del local anterior. Otras pestañas del mismo navegador quedan con la
  sesión del local nuevo y vuelven a pedir ingreso, como ya pasaba al cambiar de usuario.
- **Reporte consolidado** (`GET /reports/consolidated`, pestaña «Mis locales» del panel y página
  `/locales`): ventas, pedidos, ticket promedio, formas de pago y ventas por día de cada local y
  en total. Restaurantes: cuentas pagadas por fecha de cobro; tiendas: ventas no anuladas (los
  abonos de apartados no cuentan hasta la venta). Es la única lectura que cruza locales: no usa
  `TenantPrismaService`; los ids salen de la cuenta del token (nunca del cliente) y cada tabla
  filtra con `restaurantId = ANY(...)`. Solo totales: nada de clientes, platos ni personal.
- **La cuenta no es dato de un local**: `tp.db.account` está prohibido (como `PlatformAdmin`);
  todo pasa por `AccountsService`. Desde «Usuarios» de un local, cambiar el correo o la clave de
  un dueño solo se permite si es la propia cuenta o si esa cuenta no tiene otros locales (si no,
  un socio de un local podría quedarse con los otros locales del dueño). Agregar como dueño un
  correo que ya tiene cuenta une el local a esa cuenta sin tocar su clave; quitarle el rol,
  eliminarlo u ocultarlo solo le quita el acceso a ese local.
- **Alta desde la plataforma**: si el correo del dueño ya tiene cuenta, el local nuevo se agrega
  a ella (`joinedExistingAccount`) y la clave no cambia. Cada local conserva su suscripción,
  plan, prueba gratis y factura (la plataforma cobra por local). Empleados, dispositivos, menú,
  mesas y SRI siguen siendo por local.
- **Restablecer clave** (comando y plataforma): cambia la clave de la cuenta, vale en todos sus
  locales y cierra las sesiones de todos. Borrar un restaurante borra las cuentas que se quedan
  sin locales.

## Archivar y eliminar negocios desde la plataforma

Para los negocios que ya no funcionan, la plataforma tiene dos pasos, en este orden:

- **Archivar** (`POST /plataforma/restaurantes/:id/archivar`): guarda `restaurants.archivedAt` y
  deja el negocio suspendido con el motivo `SUSPENSION_ARCHIVADO`. Por eso todo lo que ya
  respeta la suspensión queda cortado sin código nuevo: ingreso, PIN, renovación de sesión,
  «Entrar como dueño», carta QR, tienda online y el cobro automático. Además se cierran sus
  sesiones y pantallas. Sale de la lista del panel (se ve con «Archivados»), de los totales y de
  «Mis locales» del dueño. El motivo de una suspensión anterior queda en el historial.
- **Restaurar** (`…/restaurar`): quita el archivo y la suspensión. Si su plan está vencido, el
  cobro automático lo vuelve a suspender. «Reactivar» no sirve en un archivado (409), para no
  dejarlo con acceso pero oculto.
- **Eliminar** (`…/eliminar { confirmName }`): borra para siempre el negocio y todos sus datos
  con `deleteRestaurants`. La cuenta del dueño sigue si tiene otros locales. Solo se permite si
  1. el negocio ya está archivado (dos pasos, nada se borra con un clic);
  2. se escribe su nombre exacto;
  3. no es el emisor de las facturas de doGui;
  4. **nunca pagó la suscripción**.

  Esos pagos son la contabilidad de doGui (facturas emitidas) y la base de las comisiones de los
  vendedores. Un cliente que pagó se queda archivado. El borrado queda en el log de la API con el
  correo del administrador, porque el historial del negocio se borra con él.

## Vender sin lector de códigos

Para vender sin un lector USB o Bluetooth, sea un vendedor o la caja, «Vender» tiene tres ayudas:

- **Cámara continua**: `CameraScanner` acepta `continuous`. En «Vender», la cámara queda abierta
  y cada código se agrega con un pitido (agudo si entró, grave si no) y un mensaje sobre la
  imagen. El botón «Listo (n)» cuenta las prendas agregadas.
  - Para no sumar dos veces la misma prenda, un código igual se ignora mientras siga a la vista
    y hasta 1,5 s después de dejar de verse. Para sumar otra igual se aparta el celular.
  - Tras cada lectura hay una pausa de 0,7 s.
  - «Entrada de mercadería» sigue cerrando la cámara al leer, porque ahí se cuenta cantidad.
- **Catálogo con fotos** (botón con cuadrícula): las prendas por categoría, con foto, precio y
  stock, las que tienen stock primero. Al tocar una se elige talla y color, igual que en la
  búsqueda. Se abre o cierra por equipo (`localStorage`). Desde el catálogo el cursor no vuelve
  al buscador, para que en el celular no salga el teclado encima.
- **Números del código**: con 4 dígitos o más, la búsqueda también encuentra las variantes
  cuyo código los contiene. Sirve si la etiqueta no se lee y se escriben a mano, por ejemplo,
  los últimos números. La lista muestra la talla, el color y el código. Si coincide una sola
  variante, Enter la agrega directo.
