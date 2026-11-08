# --- Compilación ---
FROM node:22-alpine AS build
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /app

# Primero solo los manifiestos, para aprovechar la caché de capas de Docker.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter "@dogui/api..."

COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @dogui/shared build && pnpm --filter @dogui/api build
# Copia la API con solo sus dependencias de producción (shared incluido) a /out.
RUN pnpm deploy --filter @dogui/api --prod /out

# --- Ejecución ---
FROM node:22-alpine
ENV NODE_ENV=production TZ=UTC
WORKDIR /app
COPY --from=build --chown=node:node /out .
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
