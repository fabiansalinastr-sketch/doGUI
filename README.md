# Dogui

Sistema de gestión para restaurantes en Ecuador: pedidos desde el celular del mesero, pantallas de
cocina por estación en tiempo real, caja y panel del dueño.

> Estado: **Etapa 1 — base del proyecto**. Las etapas siguientes se documentan aquí a medida que se
> completan.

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
pnpm db:up      # levanta solo Postgres
pnpm dev        # API en :3000 y web en :5173 (con proxy /api → API)
```

Abre http://localhost:5173.

## Opción B — Todo en Docker (para probar desde celulares y tablets)

```powershell
pnpm docker:up              # postgres + api + web (Caddy con HTTPS)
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
pnpm test:e2e     # tests e2e de la API
pnpm check        # lint + typecheck + test
```

## Credenciales del seed

Se agregan en la etapa 2.
