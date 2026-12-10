# syntax=docker/dockerfile:1

# ==============================================================================
# Stage 1: Build server bundle (@seasons/server) and web static assets (@seasons/web)
# Requires Node 24+ (native node:sqlite with WAL support, zero external DB deps)
# ==============================================================================
FROM node:24-slim AS builder

WORKDIR /app

# Copy workspace manifests first for better dependency layer caching
COPY package.json package-lock.json ./
COPY packages/game-data/package.json packages/game-data/
COPY packages/protocol/package.json packages/protocol/
COPY packages/engine/package.json packages/engine/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

RUN npm ci

# Copy source files and build both server and web production artifacts
COPY tsconfig.base.json ./
COPY packages ./packages
COPY apps ./apps

RUN npm run build

# ==============================================================================
# Stage 2: Minimal production runtime (single-container: Web + HTTP API + WS + SQLite)
# ==============================================================================
FROM node:24-slim AS runner

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001 \
    DB_PATH=/app/data/seasons.db \
    STATIC_DIR=/app/public

# Copy server bundle, its only two external runtime dependencies (immer, zod),
# and the built Vite frontend assets
COPY --from=builder /app/apps/server/dist/index.mjs ./server/index.mjs
COPY --from=builder /app/node_modules/immer ./node_modules/immer
COPY --from=builder /app/node_modules/zod ./node_modules/zod
COPY --from=builder /app/apps/web/dist ./public

# Prepare SQLite persistence directory with non-root ownership
RUN mkdir -p /app/data && chown -R node:node /app

USER node

EXPOSE 3001

VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/index.mjs"]
