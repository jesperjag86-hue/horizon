#!/bin/sh
# Starts Horizon in its container: database schema, first-start data, then the server.
set -e
npx prisma db push --skip-generate
npx tsx scripts/bootstrap.ts
exec npx next start -p "${PORT:-3000}"
