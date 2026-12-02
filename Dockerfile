# Horizon (the dashboard). Built and started by docker/docker-compose.yml:
#   npm run docker:up
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# Dependencies first (cached between builds). The Prisma schema is needed by
# the postinstall step (prisma generate).
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production \
    PORT=3000 \
    DATABASE_URL=file:/data/horizon.db \
    AUTH_TRUST_HOST=true
VOLUME /data
EXPOSE 3000
CMD ["sh", "docker/horizon-start.sh"]
