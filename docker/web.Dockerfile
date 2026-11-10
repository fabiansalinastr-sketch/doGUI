# syntax=docker/dockerfile:1
# --- Compilación de la PWA ---
FROM node:22-alpine AS build
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate \
  && pnpm config set store-dir /pnpm/store
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
# La caché de paquetes persiste entre construcciones: solo se descarga lo que cambió.
RUN --mount=type=cache,id=dogui-pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter "@dogui/web..."

COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @dogui/web build

# --- Servidor: Caddy con HTTPS local + proxy a la API ---
FROM caddy:2.8-alpine
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
