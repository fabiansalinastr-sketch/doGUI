# Bibliografía y glosario del proyecto Dogui

Referencia de los archivos, carpetas, variables y tecnologías del proyecto. Las rutas son
relativas a la raíz del repositorio. Los enlaces apuntan a la documentación oficial.

## 1. Archivos de la raíz

| Archivo | Qué es | ¿Va a Git? |
| --- | --- | --- |
| `.env` | Configuración y **secretos** de tu instalación (claves, contraseñas, IP). Lo crea `scripts/configurar.ps1` a partir de `.env.example`. **Nunca se comparte ni se sube.** | No (`.gitignore`) |
| `.env.example` | Plantilla del `.env` sin secretos reales. Documenta cada variable. | Sí |
| `package.json` | Nombre, versión, scripts (`pnpm dev`, `pnpm check`, `pnpm docker:up`…) y herramientas de desarrollo del monorepo. | Sí |
| `pnpm-lock.yaml` | Versiones exactas de todas las dependencias. Es el lockfile **oficial** del proyecto (usa pnpm). | Sí |
| `pnpm-workspace.yaml` | Declara el monorepo: `apps/*` y `packages/*`. | Sí |
| `package-lock.json` | Lockfile de **npm**. Sobra: lo generó un `npm install` por error. Ya hay `pnpm-lock.yaml`; se puede borrar. | No está registrado (aparece como `??`) |
| `docker-compose.yml` | Define los servicios: `postgres` (PostgreSQL 16), `api`, `web` (con Caddy) y `tunel` (Cloudflare, opcional). | Sí |
| `tsconfig.base.json` | Configuración base de TypeScript que heredan todos los paquetes. | Sí |
| `eslint.config.mjs` | Reglas de ESLint (`pnpm lint`). | Sí |
| `.prettierrc.json`, `.prettierignore` | Formato de código (`pnpm format`). | Sí |
| `.editorconfig`, `.gitattributes` | Estilo de editor y saltos de línea. | Sí |
| `.dockerignore` | Archivos que Docker no copia a las imágenes. | Sí |
| `.gitignore` | Archivos que Git ignora (`.env`, `node_modules`, `dist`, respaldos, certificados…). | Sí |
| `skills-lock.json` | Registro de *skills* instaladas para asistentes de IA. No es parte del producto. | No (ignorado) |
| `README.md` | Guía principal: instalación, roles, módulos y API. | Sí |

## 2. Carpetas

| Carpeta | Contenido |
| --- | --- |
| `apps/api` | API NestJS (REST + Socket.IO) y esquema Prisma (`prisma/schema.prisma`, `prisma/migrations`). |
| `apps/web` | PWA en React + Vite + Tailwind. Las pantallas de la tienda están en `src/pages/tienda`. |
| `packages/shared` | Enums, tipos y lógica compartida (cuentas, caja, carta). |
| `docker/` | `api.Dockerfile`, `web.Dockerfile`, `Caddyfile` y `certs/` (CA local, **no** se sube). |
| `scripts/` | Scripts de instalación y operación (sección 4). |
| `docs/` | `decisiones.md`, `guia-instalacion.md`, `legal/`, `marca/` y este archivo. |
| `.git` | Historial del repositorio. |
| `node_modules` | Dependencias instaladas (se regenera con `pnpm install`). |
| `.agents`, `.claude`, `.codex` | Configuración local de asistentes de IA. No es parte del producto y no va a Git ni a Docker. |

## 3. Variables del `.env`

Los valores reales **no** se documentan aquí: están solo en tu `.env`.

| Variable | Para qué sirve |
| --- | --- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` | Credenciales y puerto de la base de datos. |
| `DATABASE_URL` | Cadena de conexión que usa Prisma al correr la API en tu máquina. |
| `API_PORT`, `NODE_ENV` | Puerto de la API y modo (`development` o producción). |
| `AUTH_PIN_PEPPER` | Secreto para indexar los PIN (mínimo 16 caracteres). Cambiarlo en producción. |
| `JWT_ACCESS_SECRET` | Secreto que firma los tokens de acceso (mínimo 32 caracteres). Cambiarlo en producción. |
| `SRI_CERT_KEY` | Clave que cifra las firmas electrónicas `.p12` del SRI (mínimo 32 caracteres). Si cambia, cada negocio debe subir su firma otra vez. |
| `BREVO_API_KEY`, `MAIL_FROM` | Envío de facturas por correo con Brevo (clave y remitente verificado). |
| `CORS_ORIGINS` | Orígenes que pueden llamar a la API. |
| `LAN_IP` | IP del PC en la red local, para probar desde celulares y tablets. |
| `PUBLIC_DOMAIN`, `PUBLIC_URL`, `TUNNEL_TOKEN`, `COMPOSE_PROFILES` | Dominio propio con túnel de Cloudflare (opcional). |

## 4. Scripts (`scripts/`)

| Script | Función |
| --- | --- |
| `configurar.ps1` | Crea el `.env` y detecta la IP de la red local. |
| `certificado.ps1` | Exporta la CA local a `docker/certs/dogui-ca.crt` para confiar en el HTTPS local. |
| `configurar-tunel.ps1` | Configura el túnel de Cloudflare y el dominio propio. |
| `configurar-correo.sh` | Configura el correo (Brevo) en el servidor sin exponer la clave. |
| `respaldo.ps1`, `restaurar.ps1` | Respaldo y restauración de la base de datos (los respaldos tienen datos de clientes). |
| `empaquetar.ps1`, `publicar-servidor.sh`, `actualizar.bat` | Empaquetado, publicación en un servidor y actualización. |

## 5. Conceptos del sistema

- **Monorepo:** un solo repositorio con varios paquetes (`api`, `web`, `shared`).
- **Multi-negocio:** cada negocio tiene sus datos y su dueño nunca ve los de otro.
- **`businessType`:** `RESTAURANTE` o `TIENDA`; decide qué módulos usa el negocio.
- **Roles:** Dueño, Mesero, Cocina, Cajero, Supervisor, Repartidor y Vendedor (tienda).
- **Dispositivo vinculado + PIN:** el dueño vincula cada equipo y el personal entra con su PIN.
- **PWA:** web instalable que funciona sin conexión; requiere HTTPS.
- **Seed:** datos de ejemplo del restaurante ficticio «El Fogón Ecuatoriano».
- **Producto y variante:** un producto de tienda se vende por variantes (talla y color), cada una con su stock.
- **Kardex:** historial de movimientos de stock de una variante.
- **Apartado (layaway):** compra con abonos; el cliente se lleva el producto al liquidar.
- **Ticket de venta:** el vendedor arma la venta y la manda a caja, donde se cobra.
- **SRI:** Servicio de Rentas Internas de Ecuador; Dogui emite facturas electrónicas con firma `.p12`.
- **Dinero y fechas:** centavos enteros, porcentajes en puntos básicos (1500 = 15 %), fechas en UTC y reportes en `America/Guayaquil`.

## 6. Tecnologías y documentación oficial

| Tecnología | Uso en Dogui | Documentación |
| --- | --- | --- |
| Node.js 22 | Entorno de ejecución | https://nodejs.org/docs |
| pnpm 9 | Gestor de paquetes y workspaces | https://pnpm.io/workspaces |
| TypeScript | Lenguaje de todo el proyecto | https://www.typescriptlang.org/docs |
| NestJS | Framework de la API | https://docs.nestjs.com |
| Socket.IO | Tiempo real (cocina, avisos) | https://socket.io/docs/v4 |
| Prisma | ORM y migraciones | https://www.prisma.io/docs |
| PostgreSQL 16 | Base de datos | https://www.postgresql.org/docs/16 |
| React | Interfaz web | https://react.dev |
| Vite | Servidor de desarrollo y build | https://vite.dev/guide |
| Tailwind CSS | Estilos | https://tailwindcss.com/docs |
| Docker y Docker Compose | Despliegue | https://docs.docker.com/compose |
| Caddy | HTTPS local y servidor web | https://caddyserver.com/docs |
| Cloudflare Tunnel (`cloudflared`) | Dominio propio sin abrir puertos | https://developers.cloudflare.com/cloudflare-one/connections/connect-networks |
| Brevo | Correo transaccional | https://developers.brevo.com |
| ESLint y Prettier | Calidad y formato | https://eslint.org/docs/latest · https://prettier.io/docs |
| Jest | Tests unitarios y e2e de la API | https://jestjs.io/docs/getting-started |
| SRI Ecuador | Facturación electrónica | https://www.sri.gob.ec |
