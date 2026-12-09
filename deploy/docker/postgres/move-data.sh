#!/usr/bin/env bash
# Moves each AI app's data from its old, separate database (the volumes horizon_<app>-db-data,
# from before the one database) into its schema in Horizon's database. Run by `make up` /
# `make dev` after postgres-init and before the apps start; does nothing for an app whose
# schema already has its tables, or whose old volume is gone. Never deletes the old volume
# (`make clean-old-dbs` does, after you have checked).
#
# For each app: start its old database in a temporary container, save a full dump first
# (deploy/docker/backups/<app>-before-move.sql), rename its schema "public" to the app's name
# (the apps' tables sit in "public" there), dump that schema and restore it into Horizon's
# database as the app's own login, then compare the row counts.
set -euo pipefail
cd "$(dirname "$0")/../../.."
COMPOSE=(docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env)
BACKUPS=deploy/docker/backups
psql_new() { "${COMPOSE[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -q -d horizon "$@"; }

for app in hiro hippo hare horse; do
  volume="horizon_${app}-db-data"
  docker volume inspect "$volume" >/dev/null 2>&1 || continue
  has=$(psql_new -U postgres -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema = '$app' AND table_name = 'runs'")
  [ "$has" = "0" ] || continue

  echo "Moving $app's data from its old database into Horizon's database (schema $app)..."
  # Never two PostgreSQL servers on one data folder: stop the old database container first.
  running=$(docker ps -q --filter "volume=$volume")
  [ -z "$running" ] || docker stop $running >/dev/null
  old="horizon-move-$app"
  docker rm -f "$old" >/dev/null 2>&1 || true
  docker run -d --name "$old" -v "$volume:/var/lib/postgresql/data" postgres:17-alpine >/dev/null
  for _ in $(seq 1 30); do docker exec "$old" pg_isready -U "$app" -d "$app" >/dev/null 2>&1 && break; sleep 1; done
  old_psql() { docker exec -i "$old" psql -v ON_ERROR_STOP=1 -q -U "$app" -d "$app" "$@"; }

  mkdir -p "$BACKUPS"
  [ -f "$BACKUPS/$app-before-move.sql" ] || docker exec "$old" pg_dump -U "$app" -d "$app" > "$BACKUPS/$app-before-move.sql"
  if [ "$(old_psql -tAc "SELECT count(*) FROM pg_namespace WHERE nspname = '$app'")" = "0" ]; then
    old_psql -c "ALTER SCHEMA public RENAME TO $app; CREATE SCHEMA public;"
  fi
  # The schema exists already in Horizon's database (postgres-init): leave out its CREATE.
  docker exec "$old" pg_dump -U "$app" -d "$app" -n "$app" --no-owner --no-privileges \
    | grep -v "^CREATE SCHEMA $app;$" \
    | psql_new -U "$app" >/dev/null   # errors still show (stderr) and stop the move

  for table in runs reads documents; do
    before=$(old_psql -tAc "SELECT count(*) FROM $app.$table")
    after=$(psql_new -U "$app" -tAc "SELECT count(*) FROM $app.$table")
    [ "$before" = "$after" ] || { echo "  $app.$table: $before rows before, $after after: stopping"; docker rm -f "$old" >/dev/null; exit 1; }
    echo "  $app.$table: $after rows"
  done
  docker rm -f "$old" >/dev/null
done
