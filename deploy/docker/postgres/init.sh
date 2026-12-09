#!/bin/sh
# The one database for Horizon and the AI apps: run by the postgres-init container on every
# `make up` / `make dev`, after the postgres container is up. Safe to run again: it creates what
# is missing and sets the passwords, and never drops anything.
#
#   database "horizon"
#     schema horizon         Horizon's tables (Task, TaskEvent, User, AiApp)     login: horizon
#     schema horizon_test    Horizon's tests (emptied by every test run)         login: horizon
#     schema hiro, hippo, hare, horse   each AI app's tables                     login: the app's name
#   database "horizon_shadow"   scratch space for `make migration` (Prisma empties it), owned by horizon
#
# Each login owns only its own schema(s) and starts there (search_path), so the apps' code
# keeps saying "runs" and gets "hiro.runs". The read-only login "reporting" may read every
# schema, now and later tables alike. Passwords: HORIZON_DB_PASSWORD and REPORTING_DB_PASSWORD
# from Horizon's .env; HIRO_DB_PASSWORD, ... from each app's own deploy/docker/.env.
set -eu

for name in HORIZON_DB_PASSWORD REPORTING_DB_PASSWORD HIRO_DB_PASSWORD HIPPO_DB_PASSWORD HARE_DB_PASSWORD HORSE_DB_PASSWORD; do
  eval "value=\${$name:-}"
  if [ -z "$value" ]; then
    echo "postgres-init: $name is not set (make up creates it)"; exit 1
  fi
done

psql -v ON_ERROR_STOP=1 -q \
  -v horizon_pw="$HORIZON_DB_PASSWORD" -v reporting_pw="$REPORTING_DB_PASSWORD" \
  -v hiro_pw="$HIRO_DB_PASSWORD" -v hippo_pw="$HIPPO_DB_PASSWORD" \
  -v hare_pw="$HARE_DB_PASSWORD" -v horse_pw="$HORSE_DB_PASSWORD" <<'SQL'
-- The logins (created once; their passwords set every time, so a changed .env takes effect).
SELECT format('CREATE ROLE %I LOGIN', r)
FROM unnest(ARRAY['horizon', 'hiro', 'hippo', 'hare', 'horse', 'reporting']) AS r
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) \gexec
ALTER ROLE horizon PASSWORD :'horizon_pw';
ALTER ROLE reporting PASSWORD :'reporting_pw';
ALTER ROLE hiro PASSWORD :'hiro_pw';
ALTER ROLE hippo PASSWORD :'hippo_pw';
ALTER ROLE hare PASSWORD :'hare_pw';
ALTER ROLE horse PASSWORD :'horse_pw';

-- One schema per app, owned by its login; each login starts in its own schema.
CREATE SCHEMA IF NOT EXISTS horizon AUTHORIZATION horizon;
CREATE SCHEMA IF NOT EXISTS horizon_test AUTHORIZATION horizon;
CREATE SCHEMA IF NOT EXISTS hiro AUTHORIZATION hiro;
CREATE SCHEMA IF NOT EXISTS hippo AUTHORIZATION hippo;
CREATE SCHEMA IF NOT EXISTS hare AUTHORIZATION hare;
CREATE SCHEMA IF NOT EXISTS horse AUTHORIZATION horse;
ALTER ROLE horizon SET search_path = horizon;
ALTER ROLE hiro SET search_path = hiro;
ALTER ROLE hippo SET search_path = hippo;
ALTER ROLE hare SET search_path = hare;
ALTER ROLE horse SET search_path = horse;
ALTER ROLE reporting SET search_path = horizon, hiro, hippo, hare, horse;

-- make migration's scratch database: Horizon's login owns it, so Prisma may empty and refill it.
SELECT 'CREATE DATABASE horizon_shadow OWNER horizon'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'horizon_shadow') \gexec
DROP SCHEMA IF EXISTS horizon_shadow CASCADE;  -- the scratch schema of an earlier version

-- Nobody puts tables in "public": every table belongs to an app's schema.
REVOKE ALL ON SCHEMA public FROM PUBLIC;

-- reporting: reads every schema (the tables there now, and the ones the apps make later).
GRANT USAGE ON SCHEMA horizon, hiro, hippo, hare, horse TO reporting;
GRANT SELECT ON ALL TABLES IN SCHEMA horizon, hiro, hippo, hare, horse TO reporting;
ALTER DEFAULT PRIVILEGES FOR ROLE horizon IN SCHEMA horizon GRANT SELECT ON TABLES TO reporting;
ALTER DEFAULT PRIVILEGES FOR ROLE hiro IN SCHEMA hiro GRANT SELECT ON TABLES TO reporting;
ALTER DEFAULT PRIVILEGES FOR ROLE hippo IN SCHEMA hippo GRANT SELECT ON TABLES TO reporting;
ALTER DEFAULT PRIVILEGES FOR ROLE hare IN SCHEMA hare GRANT SELECT ON TABLES TO reporting;
ALTER DEFAULT PRIVILEGES FOR ROLE horse IN SCHEMA horse GRANT SELECT ON TABLES TO reporting;
SQL
echo "postgres-init: database horizon ready (schemas horizon, hiro, hippo, hare, horse)"
