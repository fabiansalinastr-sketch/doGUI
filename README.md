# Dogui

Sistema de gestión para restaurantes en Ecuador: pedidos desde el celular del mesero, pantallas de
cocina por estación en tiempo real, caja y panel del dueño.

> Estado: **Etapa 2 — modelo de datos y seed**. Las etapas siguientes se documentan aquí a medida
> que se completan.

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
pnpm db:seed      # BORRA todo y carga el restaurante de ejemplo con 30 días de ventas
pnpm dev          # API en :3000 y web en :5173 (con proxy /api → API)
```

Otros: `pnpm db:reset` (recrea la base desde cero y corre el seed), `pnpm db:studio` (explorador
visual de la base de datos de Prisma).

Abre http://localhost:5173.

## Opción B — Todo en Docker (para probar desde celulares y tablets)

```powershell
pnpm docker:up              # postgres + api + web (Caddy con HTTPS); la API aplica migraciones
pnpm docker:seed            # BORRA todo y carga los datos de ejemplo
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

El inicio de sesión se habilita en la etapa 3.

## Modelo de datos

Esquema en [apps/api/prisma/schema.prisma](apps/api/prisma/schema.prisma). Dinero en centavos
enteros, porcentajes en puntos básicos (1500 = 15 %), fechas en UTC y reportes en
America/Guayaquil. Las decisiones y cambios respecto al modelo inicial están en
[docs/decisiones.md](docs/decisiones.md).
