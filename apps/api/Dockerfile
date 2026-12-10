# ==============================================================================
# SAC Backend (@sac/api) — Dockerfile multi-stage para Railway (pnpm monorepo)
# Contexto de build: raíz del monorepo (SAC/)
# ==============================================================================

FROM node:22-bookworm-slim AS builder

WORKDIR /app

# Dependencias del sistema requeridas por Prisma 6 (OpenSSL) y compilación nativa (argon2)
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

# Activar exactamente pnpm@10.6.5 (coincide con packageManager del monorepo)
RUN corepack enable && corepack prepare pnpm@10.6.5 --activate

# 1. Copiar únicamente manifiestos del workspace para aprovechar cache de capas
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared-types/package.json ./packages/shared-types/
COPY apps/api/package.json ./apps/api/

# 2. Instalar dependencias del workspace filtradas a @sac/api y sus dependencias internas (@sac/shared-types)
RUN pnpm install --frozen-lockfile --filter @sac/api...

# 3. Copiar código fuente necesario (sin apps/web)
COPY packages/shared-types ./packages/shared-types
COPY apps/api ./apps/api

# 4. Compilar paquete compartido -> generar Prisma Client -> compilar NestJS
RUN pnpm --filter @sac/shared-types build \
  && pnpm --filter @sac/api prisma:generate \
  && pnpm --filter @sac/api build

# Verificar que el punto de entrada compilado exista antes de pasar a la imagen final
RUN test -f /app/apps/api/dist/main.js

# ==============================================================================
# Imagen de ejecución limpia (sin toolchain de compilación, usuario no-root)
# ==============================================================================
FROM node:22-bookworm-slim AS runner

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

RUN corepack enable && corepack prepare pnpm@10.6.5 --activate

ENV NODE_ENV=production
ENV PORT=3000

COPY --from=builder --chown=node:node /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/packages/shared-types/package.json ./packages/shared-types/
COPY --from=builder --chown=node:node /app/packages/shared-types/dist ./packages/shared-types/dist
COPY --from=builder --chown=node:node /app/apps/api/package.json ./apps/api/
COPY --from=builder --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --from=builder --chown=node:node /app/apps/api/prisma ./apps/api/prisma

USER node

EXPOSE 3000

CMD ["node", "apps/api/dist/main.js"]
