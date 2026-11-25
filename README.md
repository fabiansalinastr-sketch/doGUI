# Dogui

Sistema de gestión para restaurantes **y tiendas** en Ecuador: pedidos desde el celular del mesero,
pantallas de cocina por estación en tiempo real, caja, panel del dueño, y para tiendas inventario,
ventas de mostrador, apartados y tienda online.

> Estado: **Fase 1 completa (etapa 9 — panel del dueño)**. Después se añadieron el **módulo de tienda**
> (inventario, ventas, apartados, tienda online), **delivery** y **facturación electrónica del SRI**.

> **¿Vas a instalarlo en un restaurante?** Sigue la [guía de instalación](docs/guia-instalacion.md).

## Requisitos

- Windows 10/11 con **Docker Desktop** abierto
- **Node.js 22+** y **pnpm 9** (`npm install -g pnpm@9`)
- Git

## Estructura

```
apps/api         API NestJS (REST + Socket.IO)        → http://localhost:3000/api
apps/web         PWA React + Vite + Tailwind          → http://localhost:5173
packages/shared  Enums, tipos y lógica compartida
docker/          Dockerfiles y Caddyfile (HTTPS local)
scripts/         Scripts PowerShell
docs/            Decisiones de diseño
```

## Primer uso

```powershell
pnpm install
.\scripts\configurar.ps1        # crea .env y detecta la IP de tu red local
```

Si PowerShell bloquea el script: `powershell -ExecutionPolicy Bypass -File .\scripts\configurar.ps1`.

## Opción A — Desarrollo (recomendado para programar)

Postgres en Docker; API y web en tu máquina con recarga automática.

```powershell
pnpm db:up        # levanta solo Postgres
pnpm db:migrate   # aplica las migraciones (la primera vez y cuando cambie el esquema)
pnpm db:seed      # reemplaza el restaurante de EJEMPLO (30 días de ventas); los demás no se tocan
pnpm dev          # API en :3000 y web en :5173 (con proxy /api → API)
```

Otros: `pnpm db:reset` (recrea la base desde cero y corre el seed), `pnpm db:studio` (explorador
visual de la base de datos de Prisma).

Abre http://localhost:5173.

## Opción B — Todo en Docker (para probar desde celulares y tablets)

```powershell
pnpm docker:up              # postgres + api + web (Caddy con HTTPS); la API aplica migraciones
pnpm docker:seed            # reemplaza el restaurante de ejemplo; los demás no se tocan
.\scripts\certificado.ps1   # exporta la CA local a docker\certs\dogui-ca.crt
```

- En este PC: https://localhost
- Desde otros dispositivos en la **misma red wifi**: `https://<LAN_IP>` (la IP que mostró
  `configurar.ps1`). Instala `docker\certs\dogui-ca.crt` en cada dispositivo de prueba para que el
  navegador confíe en el certificado (el script muestra cómo en Android e iPhone). Sin HTTPS no
  funcionan el modo sin conexión, la vibración ni la instalación de la PWA.
- Si Windows pide permiso de firewall para Docker, acepta en redes privadas.
- Si los puertos 80/443 están ocupados, cambia `HTTP_PORT`/`HTTPS_PORT` en `.env`.

Comandos útiles: `pnpm docker:logs`, `pnpm docker:down`.

## Calidad

```powershell
pnpm lint         # ESLint
pnpm typecheck    # TypeScript en todos los paquetes
pnpm test         # tests unitarios
pnpm test:e2e     # tests e2e de la API (requiere Postgres levantado)
pnpm check        # lint + typecheck + test
```

## Datos de ejemplo (seed)

Restaurante **El Fogón Ecuatoriano** (ficticio): estaciones _Cocina_ y _Parrilla_, 10 mesas,
20 platos ecuatorianos en 7 categorías, ~190 clientes y ~780 pedidos de los últimos 30 días
(con cancelaciones, descuentos, pagos mixtos y cierres de caja con diferencias). La caja de hoy
queda **abierta** con las ventas del día hasta el momento del seed.

### Credenciales de prueba

| Rol    | Nombre                | Inicio de sesión                  | PIN  |
| ------ | --------------------- | --------------------------------- | ---- |
| Dueño  | María Fernanda Torres | `dueno@dogui.test` / `Dogui2026!` | 9999 |
| Mesero | Carlos Mendoza        | PIN en dispositivo vinculado      | 1111 |
| Mesero | Ana Lucía Vera        | PIN en dispositivo vinculado      | 2222 |
| Cocina | Jorge Cedeño          | PIN en dispositivo vinculado      | 3333 |
| Cocina | Luis Parrales         | PIN en dispositivo vinculado      | 4444 |
| Cajero | Gabriela Ponce        | PIN en dispositivo vinculado      | 5555 |

## Cómo probar cada rol

1. Abre la app (http://localhost:5173 en desarrollo o `https://<LAN_IP>` en Docker) e inicia
   sesión como **dueño** con `dueno@dogui.test` / `Dogui2026!`. Llegas al panel.
2. En el panel, pestaña **Dispositivos**, pulsa **Vincular este dispositivo**, ponle un nombre (p. ej. «Tablet Cocina») y
   confirma. La sesión del dueño se cierra y el equipo queda en la pantalla de **PIN**.
3. Ingresa un PIN de la tabla: `1111` → vista de mesero, `3333` → cocina, `5555` → caja.
   «Cambiar usuario» vuelve al PIN.
4. Para varios roles a la vez, vincula cada dispositivo (o cada navegador/perfil distinto: el
   vínculo se guarda por navegador). Una ventana de incógnito sirve como dispositivo aparte.
5. Desde el panel del dueño (pestaña **Dispositivos**) puedes **desvincular** un dispositivo: sus sesiones se cierran al
   instante.

Seguridad: 5 PIN incorrectos seguidos bloquean ese dispositivo 2 minutos. Un usuario de un
restaurante nunca ve datos de otro (ver tests en `apps/api/test/tenancy.e2e-spec.ts`).

### API de autenticación

| Método y ruta               | Quién       | Para qué                                          |
| --------------------------- | ----------- | ------------------------------------------------- |
| `POST /api/auth/login`      | público     | Dueño: correo + contraseña                        |
| `POST /api/auth/devices`    | dueño       | Vincula el dispositivo actual (devuelve su token) |
| `POST /api/auth/pin`        | público     | Token del dispositivo + PIN                       |
| `POST /api/auth/refresh`    | público     | Rota el refresh y entrega un token nuevo          |
| `POST /api/auth/logout`     | público     | Revoca el refresh                                 |
| `GET /api/auth/me`          | autenticado | Usuario y configuración del restaurante           |
| `GET/DELETE /api/devices`   | dueño       | Lista / desvincula dispositivos                   |
| `GET/POST/PATCH /api/users` | dueño       | Gestión de usuarios (se desactivan, no se borran) |

## Menú, estaciones y mesas (etapa 4)

- **Dueño → Panel → «Administrar menú, mesas y usuarios»** (`/admin`): categorías y platos
  (crear, editar, ordenar con ▲▼, disponible/agotado, archivar y restaurar), estaciones, mesas,
  usuarios (PIN, rol, activar/desactivar) y ajustes (IVA, precios con/sin IVA, servicio, alerta
  de cocina, límite de consumidor final, datos del RUC).
- **Mesero** (`/mesero`): menú en vivo con buscador (ignora tildes) y filtro por categoría.
- **Cocina** (`/cocina`): marcar platos **agotados** o disponibles, por estación.

**Prueba del tiempo real:** abre la vista de mesero en un dispositivo (o ventana de incógnito) y
la de cocina en otro. Al marcar un plato como «Agotado» en cocina, desaparece al instante del menú
del mesero; al volver a «Disponible», reaparece.

| Método y ruta                                           | Quién          |
| ------------------------------------------------------- | -------------- |
| `GET /api/menu`                                         | autenticado    |
| `GET /api/stations`, `GET /api/tables`                  | autenticado    |
| `POST/PATCH /api/stations…`, `/categories…`             | dueño          |
| `GET/POST/PATCH/DELETE /api/dishes…`                    | dueño          |
| `PATCH /api/dishes/:id/availability`                    | dueño y cocina |
| `POST /api/{stations,categories,dishes,tables}/reorder` | dueño          |
| `POST/PATCH /api/tables…`                               | dueño          |
| `GET/PATCH /api/restaurant/settings`                    | dueño          |

Eventos de socket (servidor → cliente): `menu.changed`, `tables.changed`, `settings.changed`.

## Pedidos (etapa 5)

Entra con un PIN de mesero (`1111` o `2222`) o como dueño y abre **Mesas** (`/mesero`):

1. Las mesas se ven por color: **gris = libre**, **azul = ocupada**, **ámbar = por cobrar**, con
   número de pedido, mesero, tiempo y consumo. «Mis mesas» filtra las tuyas. El seed deja las
   mesas 2, 5, 7 y 9 con pedidos abiertos.
2. Toca una mesa libre → (opcional) número de personas → **Tomar pedido**.
3. Busca o filtra platos y toca **+**. En **Ver pedido** ajusta cantidades, agrega notas
   («Sin cebolla», «Término medio»… o texto libre) y pulsa **Enviar a cocina**. El pedido se
   divide solo: cada estación recibe únicamente sus platos.
4. En la mesa: **+ Agregar platos** (cada envío es una ronda nueva), **Pedir cuenta**, **Mover
   mesa** (solo a mesas libres) y **Cancelar** un plato. El mesero solo cancela platos pendientes;
   ya en preparación, solo el dueño o el cajero, con motivo.

| Método y ruta                       | Quién                       |
| ----------------------------------- | --------------------------- |
| `GET /api/tables/overview`          | mesero, cajero              |
| `GET /api/tables/:id/order`         | mesero, cajero              |
| `GET /api/orders/:id`               | mesero, cajero              |
| `POST /api/orders`                  | mesero (idempotente)        |
| `POST /api/orders/:id/rounds`       | mesero (idempotente)        |
| `POST /api/order-items/:id/cancel`  | mesero (pendientes), cajero |
| `POST /api/orders/:id/move`         | mesero, cajero              |
| `POST /api/orders/:id/request-bill` | mesero                      |
| `POST /api/orders/:id/close-empty`  | mesero, cajero              |

El dueño puede usar todas las rutas. Eventos nuevos: `order.updated` (a todo el restaurante),
`kds.ticketNew` y `kds.itemCancelled` (solo a la estación). Comando del cliente: `station.join`.

## Pantalla de cocina y avisos (etapa 6)

**Cocina** (tablet en horizontal): entra con el PIN `3333` (o `4444`) y elige la estación
(**Cocina** o **Parrilla**); la elección queda guardada en esa tablet.

- Tarjetas por pedido y ronda, de la más antigua a la más nueva, con mesa, mesero, notas en
  amarillo y el tiempo transcurrido. Borde **ámbar** al acercarse a la alerta y tarjeta **roja
  «ATRASADO»** al superar los minutos configurados (Ajustes → alerta en cocina; 15 por defecto).
- **Preparar** / **Listo** por plato y **✓ Todo listo** por tarjeta. Tras cada toque aparece
  **Deshacer** durante unos segundos.
- Sonido al llegar un pedido nuevo y al cancelarse un plato (pulsa **Activar sonido** la primera
  vez). **Pantalla completa** para la tablet. La pestaña **Disponibilidad** marca platos agotados.

**Mesero**: al marcar «Listo», el mesero que tomó el pedido recibe un aviso en pantalla con sonido
y vibración (pulsa **Activar avisos** una vez). En **Mesas** aparece «Listos para llevar» con el
botón **Entregado**; en la mesa, cada plato listo tiene su botón **Entregado**.

**Probarlo:** abre cocina en una ventana de incógnito (o en la tablet) y el mesero en otra; envía
un pedido desde el mesero, márcalo listo en cocina y mira llegar el aviso.

| Método y ruta                       | Quién  |
| ----------------------------------- | ------ |
| `GET /api/kds/stations/:id/tickets` | cocina |
| `POST /api/kds/items/status`        | cocina |
| `POST /api/kds/items/undo`          | cocina |
| `GET /api/ready-items`              | mesero |
| `POST /api/order-items/deliver`     | mesero |

Eventos nuevos: `kds.itemsUpdated` (a la estación), `waiter.itemReady` y `waiter.readyUndone`
(solo al mesero del pedido).

## Sin conexión (etapa 7)

La app del mesero sigue funcionando si se cae el wifi o el servidor:

- Una franja arriba indica el estado: **ámbar «Sin conexión»** con cuántos envíos están guardados
  en el dispositivo, **azul «pendientes de sincronizar»** mientras se envían, y **roja** si el
  servidor rechazó alguno (p. ej. un plato que se agotó). **Ver** abre la lista de pendientes
  (`/mesero/pendientes`), con **Enviar ahora**, **Reintentar** y **Descartar**.
- Sin conexión se puede **abrir mesa, agregar platos y marcar entregados**. Lo pendiente aparece
  en la mesa con borde punteado «⏳ Pendiente de enviar a cocina» y en Mesas como «⏳ por enviar».
  **Pedir cuenta, mover mesa y cancelar** necesitan conexión.
- Al volver la conexión todo se envía solo, en orden y sin duplicar.
- El menú, las mesas y los platos listos se guardan en el dispositivo al entrar, para poder
  trabajar aunque la conexión se caiga después.
- Cada envío queda a nombre de quien lo hizo. **Sin conexión no se puede volver a entrar con
  PIN**: la app lo advierte antes de «Cambiar usuario».

**Probarlo (escritorio):** en Chrome, abre DevTools → pestaña _Network_ → _Offline_. Toma un
pedido, mira la franja y la mesa, y vuelve a _No throttling_: el pedido llega a cocina solo.

**Instalar la PWA:** con HTTPS (Docker + certificado instalado), en Android usa «Agregar a la
pantalla de inicio» / «Instalar app». La app abre aunque no haya red.

## Caja (etapa 8)

Entra con el PIN de caja (`5555`) o como dueño y abre **Caja** (`/caja`):

1. **Abrir caja** con el efectivo inicial. Sin caja abierta no se puede cobrar. (El seed deja
   abierta la caja del día si se ejecuta después de las 10:45.)
2. Las mesas **por cobrar** aparecen arriba (ámbar), luego las ocupadas. Toca una mesa.
3. Elige cómo se cobra: **una cuenta**, **partes iguales** (cada persona paga lo mismo, ±1
   centavo) o **por platos** (asigna cada plato a una parte). Se ve el detalle: subtotal,
   descuento, base sin IVA, IVA, servicio y total. Los platos cancelados no se cobran.
4. **Descuento** (monto o %), con motivo obligatorio.
5. **Cobrar**: comprobante a «Consumidor final», cédula, RUC o teléfono (se valida el dígito
   verificador y se reconoce al cliente que ya vino). Pago en efectivo (con vuelto y botones de
   billete), tarjeta o transferencia, o **mixto**. Sobre USD 50 hace falta cédula o RUC.
6. **🖨 Imprimir** abre el comprobante de 80 mm y el diálogo de impresión del navegador
   (elige la impresora térmica y tamaño de papel 80 mm).
7. **Cerrar caja**: totales por método, efectivo esperado, el conteo real y la diferencia
   (con observación obligatoria si no cuadra).

| Método y ruta                       | Para qué                                     |
| ----------------------------------- | -------------------------------------------- |
| `GET /api/cash-sessions/current`    | Caja abierta (204 si está cerrada)           |
| `POST /api/cash-sessions/open`      | Abrir con monto inicial                      |
| `POST /api/cash-sessions/:id/close` | Cerrar con el conteo real                    |
| `GET /api/cash-sessions`            | Historial de cierres                         |
| `GET /api/orders/:id/billing`       | Consumo, totales y partes de una mesa        |
| `POST /api/orders/:id/bills`        | Generar cuenta: una, partes iguales o platos |
| `POST /api/orders/:id/bills/reset`  | Deshacer una división sin cobrar             |
| `POST /api/bills/:id/discount`      | Descuento con motivo                         |
| `POST /api/bills/:id/pay`           | Cobro (mixto) + cliente + comprobante        |
| `GET /api/customers/lookup?q=`      | Buscar cliente por cédula, RUC o teléfono    |
| `GET /api/invoices/:id`             | Datos del comprobante para imprimir          |

Todas son para cajero y dueño. Eventos nuevos: `cash.sessionUpdated` y `bill.paid` (a caja y
dueño). La facturación electrónica con el SRI se describe en «Facturación electrónica (SRI) y correo».

## Panel del dueño (etapa 9)

Entra como dueño (`dueno@dogui.test` / `Dogui2026!`, o PIN `9999`) y abre `/panel`:

- **Ventas → hoy, en vivo:** ventas del día (comparadas con el mismo día de la semana pasada hasta
  la misma hora), pedidos cobrados, comensales, ticket promedio, mesas ocupadas y por cobrar,
  consumo de las mesas abiertas, cobros por forma de pago y, por estación, platos en cola,
  preparando y listos, los atrasados (más del tiempo de alerta de cocina) y el tiempo promedio de
  preparación de hoy. Se actualiza solo con cada cobro o cambio de pedido, y cada minuto.
- **Ventas → periodo** (hoy, 7, 30 o 90 días): ventas, pedidos y ticket promedio contra el
  periodo anterior; ventas por día, por hora y por día de la semana (promedio, para no favorecer
  al día que aparece 5 veces); platos más vendidos; formas de pago; tiempo de preparación por
  estación; clientes recurrentes; platos anulados y descuentos con quién, cuándo y por qué.
  Pasa el mouse (o toca) una columna para ver el valor; «Ver como tabla» muestra los números.
- **Cierres de caja:** cada caja con ventas por método, efectivo esperado, contado y la
  diferencia (cuadrada, faltante o sobrante), y un resumen de los últimos cierres.
- **Dispositivos:** vincular y desvincular equipos.

Para verlo moverse: con el panel abierto, cobra una mesa desde otra ventana (PIN `5555`) o marca
platos en cocina (PIN `3333`).

| Método y ruta                                  | Para qué                           |
| ---------------------------------------------- | ---------------------------------- |
| `GET /api/reports/live`                        | Lo de hoy, en vivo                 |
| `GET /api/reports/period?from=AAAA-MM-DD&to=…` | Reporte de un periodo (≤ 366 días) |

Solo para el dueño. Todas las fechas y horas son de Ecuador (`America/Guayaquil`): un cobro a
las 23:30 cuenta en ese día, no en el siguiente (lo comprueba `apps/api/test/reports.e2e-spec.ts`).

## Nombre en la mesa y platos en varias estaciones

- **A nombre de:** al abrir una mesa, el mesero puede escribir a nombre de quién está (opcional);
  en la mesa, **Cambiar** lo edita. Se ve en mesas, cocina, caja y panel.
- **Platos en varias estaciones:** en **Administrar → Menú**, al editar un plato, marca en
  **«También se prepara en»** las estaciones adicionales (ej.: arroz con carne asada → Cocina y
  Parrilla). Cada estación recibe el plato en su pantalla; el mesero ve el avance («1 de 2 listo»)
  y recibe un solo aviso cuando todas terminan. En la cuenta sale una sola vez.

## Restaurantes nuevos (varios clientes)

doGui es multi-restaurante: cada restaurante tiene sus propios datos y su dueño nunca ve los de
otro. Para dar de alta un cliente nuevo, en el servidor:

```powershell
pnpm restaurante:crear            # en desarrollo: pregunta los datos uno por uno
pnpm docker:restaurante:crear     # lo mismo, en la instalación con Docker
```

Pide nombre, razón social, RUC, dirección, teléfono, y nombre, correo y PIN (opcional) del dueño;
valida el RUC y el teléfono, muestra un resumen y pide confirmación. Crea el restaurante **vacío**
(con IVA 15 % y servicio 10 % por defecto) y una **contraseña temporal** para el dueño, que se
muestra una sola vez. El dueño entra con su correo y arma estaciones, menú, mesas y empleados
desde **Administrar**, y vincula sus dispositivos desde el panel.

Sin preguntas (para scripts):

```powershell
pnpm restaurante:crear -- --nombre "El Dorado" --ruc 0991234578001 --dueno "Ana Pérez" --correo ana@eldorado.ec --si
```

Opciones: `--nombre`, `--razon-social`, `--ruc`, `--direccion`, `--telefono`, `--slug`,
`--dueno`, `--correo`, `--clave` (si no se da, se genera una temporal), `--pin`, `--si`.

El seed **solo** reemplaza el restaurante de ejemplo (identificador `el-fogon`): los restaurantes
creados con este comando se conservan.

## Plataforma doGui (administrador del sistema)

Para quien vende doGui: una cuenta aparte, que no pertenece a ningún restaurante, con su propio
ingreso en `/plataforma` (por ejemplo `https://localhost/plataforma`).

Crear o restablecer la cuenta (en el servidor):

```powershell
pnpm docker:plataforma:admin      # pregunta nombre y correo; muestra una contraseña temporal
pnpm plataforma:admin -- --nombre "Tu nombre" --correo tu@correo.com --clave "nueva-clave-segura"
```

En el panel ves:

- Totales: restaurantes (activos y suspendidos), usuarios activos, dueños (con o sin PIN) y
  ventas del mes de todos los restaurantes.
- Por restaurante: RUC, fecha de alta, usuarios activos por rol, dispositivos vinculados, sus
  dueños (correo, **si tienen PIN** y último ingreso), ventas y pedidos del mes, y último uso.
- **Nuevo restaurante:** lo crea con su dueño y muestra una contraseña temporal una sola vez.
- **Restablecer contraseña** de un dueño que la olvidó: genera una temporal (se muestra una
  sola vez) y cierra sus sesiones abiertas.
- **Suspender / Reactivar:** un restaurante suspendido no puede entrar (correo, PIN ni sesiones
  abiertas, que se cierran a más tardar en 15 minutos); sus datos se conservan.

Los PIN y contraseñas se guardan cifrados (hash): **nadie puede verlos**, ni siquiera el
administrador. Solo se muestra si el dueño tiene PIN, y una contraseña olvidada se reemplaza.

También por comando, en el servidor:

```powershell
pnpm docker:usuario:clave -- --correo dueno@restaurante.ec                 # genera una temporal
pnpm docker:usuario:clave -- --correo dueno@restaurante.ec --clave "Nueva-2026"
```

## Datos tributarios, IVA por plato y notas de crédito

- **Ajustes → Datos tributarios:** régimen (general o RIMPE), contabilidad, contribuyente especial y
  dirección de la matriz. Salen en el comprobante.
- **Menú → plato → IVA del plato:** la general del restaurante, 0 %, 5 % o 15 %. El comprobante y la
  cuenta muestran el subtotal y el IVA de cada tarifa.
- **Caja → Comprobantes:** lista y búsqueda (número, cliente, cédula/RUC). Al abrir uno, el dueño
  puede **Anular** con nota de crédito: motivo y forma de devolución. La venta sale de los reportes
  y lo devuelto se descuenta de la caja abierta.

## Carta QR y pedidos para llevar

- **Administrar → Mesas → Carteles QR:** un cartel por mesa para imprimir. El cliente escanea y ve
  la carta en su celular (sin descargar nada).
- **Desde la carta** el cliente puede **pedir**, **llamar al mesero** o **pedir la cuenta**. Los
  pedidos llegan a los meseros («Desde las mesas») y van a cocina solo cuando el mesero toca
  **Enviar a cocina**. El cliente ve el avance de su pedido.
- **Administrar → Ajustes → Carta QR:** apagada, solo ver o ver y pedir.
- **Para llevar** (pantalla de mesas del mesero): pide un nombre y abre un pedido sin mesa; se
  cobra en caja como cualquier otro.

## Opciones del plato

- **Administrar → Menú → plato → Opciones para elegir:** grupos como «Guarnición» (obligatorio,
  elige 1), «Término» o «Extras» (con precio). Hay atajos para crearlos y cada opción se puede
  marcar como agotada.
- El mesero y la carta QR no dejan agregar el plato sin elegir lo obligatorio; los extras suman al
  precio. Cocina, caja y el comprobante muestran lo elegido.

## Supervisor y eliminar

- **Supervisor** (Administrar → Usuarios → rol Supervisor): entra con PIN, ve y maneja mesas,
  pedidos y cocina. No entra a caja, menú ni administración.
- **Eliminar** usuarios y platos (ícono de papelera): lo que nunca se usó se borra por completo;
  lo que tiene historial queda oculto en «Eliminados» y se puede recuperar.

## Estilo de la carta y caja

- **Ajustes → Estilo de la carta QR:** Noche, Claro, Rústico o Elegante, el color de tu marca y
  tu logo, con vista previa. Los carteles QR usan el mismo estilo.
- **Caja:** «A nombre de» para consumidor final; en transferencias, titular y **foto del
  comprobante** (privada: solo caja y dueño la ven, desde el comprobante).

## Módulo de tienda (boutiques y comercios)

Dogui sirve para dos tipos de negocio: **restaurante** y **tienda**. Cada negocio elige uno al
crearse (`businessType`: `RESTAURANTE` o `TIENDA`). La tienda comparte con el restaurante los
usuarios, dispositivos con PIN, caja, facturación y panel, pero cambia mesas y cocina por
inventario y ventas de mostrador.

Crear una tienda nueva: desde el panel de plataforma (`/plataforma` → **Nuevo negocio**), eligiendo el
tipo **TIENDA**. El script `pnpm restaurante:crear` crea siempre restaurantes. La tienda entra por `/tienda`.

### Quién usa qué

| Rol      | Qué hace en la tienda                                                                 |
| -------- | ------------------------------------------------------------------------------------- |
| Dueño    | Todo: resumen, productos, entrada de mercadería, tienda online, usuarios y ajustes    |
| Cajero   | Vender, cobrar tickets, ventas, apartados, pedidos web y delivery                     |
| Vendedor | Arma la venta y la manda a caja como **ticket** (no cobra); ve sus ventas (`/tienda/vendedor`) |
| Repartidor | Ve solo sus entregas a domicilio (`/reparto`)                                       |

### Secciones (`/tienda`)

- **Resumen** (dueño): ventas e indicadores de la tienda.
- **Vender:** busca por nombre o escanea el código de barras, elige talla y color, y cobra
  (efectivo, tarjeta, transferencia o mixto). Usa la misma caja y numeración que el resto del negocio.
- **Ventas:** historial con detalle y comprobante; **cambio** de talla o color (con crédito y cobro de
  la diferencia) y **anulación**. Incluye ventas por vendedor.
- **Apartados:** el cliente deja un abono y se lleva el producto al liquidar; cada abono y la
  liquidación tienen comprobante, y se puede cancelar.
- **Pedidos web:** pedidos de la tienda online; se confirman, se preparan y se entregan o retiran.
- **Delivery:** zonas con costo, repartidores con ubicación en vivo, tiempos y reporte.
- **Tienda online** (dueño): catálogo público por QR en `/t/<slug>`, con retiro y/o envío a
  domicilio, costo de envío, WhatsApp y datos de pago; se puede pausar.
- **Productos** (dueño): productos con **variantes** de talla y color, precio, IVA, imagen y
  archivado. **Etiquetas** imprime códigos de barras (EAN-13 internos que empiezan en 2).
- **Entrada de mercadería** (dueño): registra compras y ajustes; cada variante tiene su **kardex**
  (movimientos de stock).

### API de la tienda

| Método y ruta                                        | Para qué                                       |
| ---------------------------------------------------- | ---------------------------------------------- |
| `GET/POST/PATCH /api/products`, `/api/products/:id`  | Productos y variantes                          |
| `POST /api/products/:id/archive` / `restore`         | Archivar y recuperar                           |
| `GET /api/variants/:id/kardex`, `/variants/codigo/:c`| Kardex y búsqueda por código de barras         |
| `POST /api/stock/entries`, `/api/stock/adjust`       | Entradas y ajustes de stock                    |
| `GET /api/inventory/summary`                         | Resumen del inventario                         |
| `POST /api/sales`, `GET /api/sales[/:id]`            | Ventas de mostrador                            |
| `POST /api/sales/:id/exchange` / `void`              | Cambios y anulaciones                          |
| `POST /api/store-orders/:id/charge`                  | Cobrar un ticket o pedido web en caja          |
| `GET/POST /api/layaways`, `/:id/payments`, `/complete`, `/cancel` | Apartados                         |
| `GET/PATCH /api/store-online`, `pause`, `resume`     | Configuración de la tienda online              |
| `GET /api/tienda-publica/:slug`, `POST …/pedidos`    | Catálogo y pedidos públicos (sin login)        |
| `GET /api/store-orders`, `/:id/advance`, `/cancel`   | Pedidos de la tienda online                    |

## Delivery y pedidos web (restaurante y tienda)

- **Restaurante:** los clientes piden desde `/pedir/<slug>` (retiro o domicilio); el personal los
  gestiona en **Pedidos web** (`/pedidos-web`) y **Delivery** (`/delivery`).
- **Zonas de entrega** con costo (`/api/delivery-zones`), **repartidores** (rol Repartidor) que
  comparten su ubicación y marcan *salió* y *entregado*, y reporte de pedidos online y tiempos.
- El cliente sigue su pedido con un enlace (`/pedir/<slug>/pedido/<token>` o
  `/t/<slug>/pedido/<token>`).

## Facturación electrónica (SRI) y correo

La facturación **ya no es simulada**: Dogui emite facturas electrónicas directamente al SRI
(firma XML con el certificado `.p12`, envío, autorización y reintentos en segundo plano).

- **Administrar → SRI** (`/admin/sri`): carga de la firma electrónica (`.p12`) y datos de emisión.
- El comprobante autorizado se envía por **correo al cliente** (Brevo). Variables en `.env`:
  `SRI_CERT_KEY` (clave que cifra las firmas `.p12` guardadas; mínimo 32 caracteres), `BREVO_API_KEY` y `MAIL_FROM`.
- Hay un script para configurar el correo en el servidor sin exponer la clave.
- Contacto de privacidad y documentos legales: carpeta [docs/legal](docs/legal).

## Modelo de datos

Esquema en [apps/api/prisma/schema.prisma](apps/api/prisma/schema.prisma). Dinero en centavos
enteros, porcentajes en puntos básicos (1500 = 15 %), fechas en UTC y reportes en
America/Guayaquil. Las decisiones y cambios respecto al modelo inicial están en
[docs/decisiones.md](docs/decisiones.md).
