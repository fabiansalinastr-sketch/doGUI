# syntax=docker/dockerfile:1
# --- Compilación ---
FROM node:22-alpine AS build
RUN apk add --no-cache openssl && corepack enable && corepack prepare pnpm@9.15.9 --activate \
  && pnpm config set store-dir /pnpm/store
WORKDIR /app

# Primero solo manifiestos y esquema (el postinstall de la API ejecuta `prisma generate`),
# para aprovechar la caché de capas de Docker.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/api/prisma apps/api/prisma
COPY packages/shared/package.json packages/shared/
# La caché de paquetes persiste entre construcciones: solo se descarga lo que cambió.
RUN --mount=type=cache,id=dogui-pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter "@dogui/api..."

COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @dogui/shared build && pnpm --filter @dogui/api build
# Copia la API con solo sus dependencias de producción (shared incluido) a /out
# y genera ahí el cliente Prisma para Alpine.
RUN --mount=type=cache,id=dogui-pnpm,target=/pnpm/store pnpm deploy --filter @dogui/api --prod /out \
  && cd /out && node node_modules/prisma/build/index.js generate

# --- Ejecución ---
FROM node:22-alpine
RUN apk add --no-cache openssl
ENV NODE_ENV=production TZ=UTC
WORKDIR /app
# Los archivos quedan de root y el proceso corre como "node": solo los lee (más rápido que
# cambiarles el dueño y la app no puede modificarse a sí misma).
COPY --from=build /out .
USER node
EXPOSE 3000
# Aplica las migraciones pendientes y arranca la API.
CMD ["sh", "-c", "node node_modules/prisma/build/index.js migrate deploy && node dist/main.js"]
