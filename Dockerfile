# Horizon (the dashboard). Images from one build (normally built by `make up` / `make dev`):
#
#   --target runtime  horizon-dashboard          the server: node server.js
#   --target migrate  horizon-dashboard-migrate  the database step, run first
#   --target dev      horizon-dashboard-dev      `make dev`: next dev, source mounted from the host
#
# In Kubernetes the migrate image runs as an init container before the server;
# in Docker Compose as the one-shot service horizon-migrate. Neither uses npm at runtime.

FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# ---- dependencies (cached between builds); prisma generate runs on install ----
FROM base AS deps
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

# ---- dev: `make dev`, `make test`, ... The source is mounted over /app; node_modules
# stay the image's own (Linux builds of prisma, esbuild, tailwind). ----
FROM deps AS dev
ENV DATABASE_URL=file:/data/horizon.db AUTH_TRUST_HOST=true NEXT_TELEMETRY_DISABLED=1
EXPOSE 3000
CMD ["node_modules/.bin/next", "dev", "--hostname", "0.0.0.0", "--port", "3000"]

# ---- build: the Next.js standalone server, and the bootstrap script as plain JS ----
FROM deps AS build
COPY . .
RUN npm run build \
 && node_modules/.bin/esbuild scripts/bootstrap.ts --bundle --platform=node --format=cjs \
      --outfile=dist/bootstrap.cjs --external:@prisma/client --external:bcryptjs

# ---- migrate: prisma migrate deploy + first-start data ----
FROM base AS migrate
ENV NODE_ENV=production DATABASE_URL=file:/data/horizon.db
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/dist ./dist
COPY docker/horizon-migrate.sh ./
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
CMD ["sh", "horizon-migrate.sh"]

# ---- runtime: only the standalone server ----
FROM base AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATABASE_URL=file:/data/horizon.db \
    AUTH_TRUST_HOST=true \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
CMD ["node", "server.js"]
