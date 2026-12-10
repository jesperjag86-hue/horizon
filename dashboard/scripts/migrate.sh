#!/bin/sh
# Horizon's database step, run before the server starts (the horizon-migrate
# service in Docker Compose). No npm needed.
set -e
PRISMA="node node_modules/prisma/build/index.js"

# HORIZON_ENV=prod: refuse settings meant for tests before touching the database.
node dist/bootstrap.cjs --check

# Apply the migrations in prisma/migrations. A database created earlier with
# `prisma db push` has the tables but no migration history: mark the first
# migration as applied (a "baseline") and continue.
if ! $PRISMA migrate deploy 2>/tmp/migrate.err; then
  if grep -q "P3005" /tmp/migrate.err; then
    echo "Existing database without migration history: marking 0001_init as applied"
    $PRISMA migrate resolve --applied 0001_init
    $PRISMA migrate deploy
  else
    cat /tmp/migrate.err >&2; exit 1
  fi
fi

# Admin user, demo accounts, the apps' API keys (safe to run on every start).
node dist/bootstrap.cjs
