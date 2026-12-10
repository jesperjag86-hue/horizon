#!/usr/bin/env bash
# Runs Horizon, the AI apps and the mail handler in Docker. Called by the Makefile:
#   make up     the production images
#   make dev    development: your source mounted, code changes reload by themselves
#   make down / logs / ps / reset
# Creates deploy/docker/.env (secrets, API keys) the first time.
set -u
cd "$(dirname "$0")/../.."
BASE=(docker compose -f deploy/docker/docker-compose.yml --env-file deploy/docker/.env)
# Both files: describes every container and volume of either mode (for down, logs, reset).
ALL=(docker compose -f deploy/docker/docker-compose.yml -f deploy/docker/docker-compose.dev.yml --env-file deploy/docker/.env)
ENV_FILE=deploy/docker/.env
PORTS=(3000 8001 8002 8003 8005)

# LOGIN_REQUIRED in .env (default true) is what the containers know as DEMO_MODE, the
# other way round: LOGIN_REQUIRED=false turns demo mode on (one-click logins and the demo
# controls). Exported here, so it wins over .env when compose fills in ${DEMO_MODE}.
demo_mode_from_env() {
  local login
  login=$(grep '^LOGIN_REQUIRED=' "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2 | tr -d ' "' | tr '[:upper:]' '[:lower:]')
  if [ "$login" = "false" ]; then export DEMO_MODE=true; else export DEMO_MODE=false; fi
  # The apps answer the demo controls when Horizon offers them: in demo mode, or with DEMO_CONTROLS.
  local controls
  controls=$(grep '^DEMO_CONTROLS=' "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2 | tr -d ' "' | tr '[:upper:]' '[:lower:]')
  if [ "$DEMO_MODE" = "true" ] || [ "$controls" = "true" ]; then export APPS_DEMO_MODE=true; else export APPS_DEMO_MODE=false; fi
}

need_docker() {
  if ! docker info >/dev/null 2>&1; then
    echo "Docker is not running. Start Docker Desktop and try again."; exit 1
  fi
}

random() { openssl rand -hex "${1:-24}"; }

setup_env() {
  [ -f "$ENV_FILE" ] && return
  echo "Creating $ENV_FILE with fresh secrets and API keys..."
  sed \
    -e "s|^AUTH_SECRET=.*|AUTH_SECRET=$(openssl rand -base64 32)|" \
    -e "s|^SEED_ADMIN_PASSWORD=.*|SEED_ADMIN_PASSWORD=$(random 8)|" \
    -e "s|^DEMO_CONTROL_TOKEN=.*|DEMO_CONTROL_TOKEN=$(random)|" \
    -e "s|^HIRO_API_KEY=.*|HIRO_API_KEY=hz_hiro_$(random)|" \
    -e "s|^HIPPO_API_KEY=.*|HIPPO_API_KEY=hz_hippo_$(random)|" \
    -e "s|^HORSE_API_KEY=.*|HORSE_API_KEY=hz_horse_$(random)|" \
    -e "s|^HARE_API_KEY=.*|HARE_API_KEY=hz_hare_$(random)|" \
    -e "s|^MAIL_API_KEY=.*|MAIL_API_KEY=hz_mail_$(random)|" \
    -e "s|^INBOX_TOKEN=.*|INBOX_TOKEN=$(random)|" \
    -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(random)|" \
    -e "s|^HORIZON_DB_PASSWORD=.*|HORIZON_DB_PASSWORD=$(random)|" \
    -e "s|^REPORTING_DB_PASSWORD=.*|REPORTING_DB_PASSWORD=$(random)|" \
    deploy/docker/.env.example > "$ENV_FILE"
}

# Settings added after .env was created: appended with a fresh value.
add_missing_env() {
  # DEMO_MODE was renamed LOGIN_REQUIRED (the other way round): convert an older .env.
  if grep -q '^DEMO_MODE=' "$ENV_FILE" && ! grep -q '^LOGIN_REQUIRED=' "$ENV_FILE"; then
    local old login=true
    old=$(grep '^DEMO_MODE=' "$ENV_FILE" | tail -1 | cut -d= -f2 | tr -d ' "' | tr '[:upper:]' '[:lower:]')
    [ "$old" = "true" ] && login=false
    sed -i.bak -e "s|^DEMO_MODE=.*|LOGIN_REQUIRED=$login|" "$ENV_FILE" && rm -f "$ENV_FILE.bak"
    echo "Renamed DEMO_MODE=$old to LOGIN_REQUIRED=$login in $ENV_FILE"
  fi
  grep -q '^LOGIN_REQUIRED=' "$ENV_FILE" || {
    printf '\n# Login: true = email and password; false = one-click logins and the demo controls\nLOGIN_REQUIRED=true\n' >> "$ENV_FILE"
    echo "Added LOGIN_REQUIRED=true to $ENV_FILE"
  }
  grep -q '^HORIZON_ENV=' "$ENV_FILE" || {
    printf '\n# local, dev, test or prod (prod refuses settings meant for tests)\nHORIZON_ENV=local\nAPPROVED_SERVICES=\n' >> "$ENV_FILE"
    echo "Added HORIZON_ENV=local to $ENV_FILE"
  }
  # The one database (postgres): its admin, Horizon's and the read-only reporting login.
  local name
  for name in POSTGRES_PASSWORD HORIZON_DB_PASSWORD REPORTING_DB_PASSWORD; do
    if [ -z "$(grep "^$name=" "$ENV_FILE" | tail -1 | cut -d= -f2-)" ]; then
      grep -q "^$name=" "$ENV_FILE" && sed -i.bak -e "/^$name=/d" "$ENV_FILE" && rm -f "$ENV_FILE.bak"
      printf '%s=%s\n' "$name" "$(random)" >> "$ENV_FILE"
      echo "Added $name to $ENV_FILE"
    fi
  done
}

# Each AI app's database password lives in that app's own deploy/docker/.env (<APP>_DB_PASSWORD): its
# database and run service read it from there, inside Horizon and when the app runs on its
# own. An older Horizon .env still holding one: it moves to the app's .env (the existing
# database was created with it). Missing everywhere: a random one is created.
app_db_passwords() {
  local app APP dir project_env value old
  for app in hiro hippo hare horse; do
    APP=$(echo "$app" | tr '[:lower:]' '[:upper:]')
    dir=$(grep "^${APP}_PROJECT_DIR=" "$ENV_FILE" | tail -1 | cut -d= -f2)
    dir="deploy/docker/${dir:-../../../$app}"
    if [ ! -d "$dir" ]; then
      echo "The $app project is not at $dir: set ${APP}_PROJECT_DIR in $ENV_FILE"; exit 1
    fi
    project_env="$dir/deploy/docker/.env"
    value=$(grep "^${APP}_DB_PASSWORD=" "$project_env" 2>/dev/null | tail -1 | cut -d= -f2-)
    old=$(grep "^${APP}_DB_PASSWORD=" "$ENV_FILE" | tail -1 | cut -d= -f2-)
    if [ -n "$old" ] && [ -n "$value" ] && [ "$old" != "$value" ]; then
      echo "${APP}_DB_PASSWORD differs in $ENV_FILE and $project_env. Keep the one ${app}'s database"
      echo "login has in $project_env, and delete the line from $ENV_FILE."; exit 1
    fi
    if [ -z "$value" ]; then
      value=${old:-$(random)}
      if grep -q "^${APP}_DB_PASSWORD=" "$project_env" 2>/dev/null; then
        sed -i.bak -e "s|^${APP}_DB_PASSWORD=.*|${APP}_DB_PASSWORD=$value|" "$project_env" && rm -f "$project_env.bak"
      else
        printf '\n# The password of %s login in the database, for Horizon and for make up in this project\n%s_DB_PASSWORD=%s\n' \
          "$app" "$APP" "$value" >> "$project_env"
      fi
      echo "Set ${APP}_DB_PASSWORD in $project_env"
    fi
    if grep -q "^${APP}_DB_PASSWORD=" "$ENV_FILE"; then
      sed -i.bak -e "/^${APP}_DB_PASSWORD=/d" "$ENV_FILE" && rm -f "$ENV_FILE.bak"
      echo "Moved ${APP}_DB_PASSWORD from $ENV_FILE to $project_env"
    fi
  done
}

# Our own containers may hold the ports (they are replaced); anything else is reported.
check_ports() {
  local blocked=""
  for port in "${PORTS[@]}"; do
    for pid in $(lsof -ti ":$port" -sTCP:LISTEN 2>/dev/null); do
      local cmd; cmd=$(ps -p "$pid" -o command= 2>/dev/null)
      case "$cmd" in
        *com.docker*|*docker-proxy*|*vpnkit*) ;;
        *) blocked="$blocked\n  port $port: $(echo "$cmd" | cut -c1-70) (pid $pid)" ;;
      esac
    done
  done
  if [ -n "$blocked" ]; then
    echo -e "These ports are used by other programs; stop them first:$blocked"; exit 1
  fi
}

# The one database first: postgres up, its schemas and logins (postgres-init), and the apps'
# data from their old separate databases moved in (once; postgres/move-data.sh), before the
# apps start and make empty tables of their own.
database_first() {  # compose command...
  # The apps' old database containers (from before the one database) hold its port: stop them.
  local app old
  for app in hiro hippo hare horse; do
    old=$(docker ps -q --filter "volume=horizon_${app}-db-data")
    [ -z "$old" ] || docker stop $old >/dev/null
  done
  "$@" up -d --wait postgres || exit 1
  "$@" run --rm --no-deps postgres-init || exit 1
  bash deploy/docker/postgres/move-data.sh || exit 1
}

wait_healthy() {  # compose command...
  echo "Waiting for the containers to be healthy (the first start takes a little longer)..."
  for _ in $(seq 1 150); do
    local healthy; healthy=$("$@" ps --format '{{.Service}}={{.Health}}' 2>/dev/null | grep -c "=healthy")
    if [ "$healthy" -ge 11 ]; then return 0; fi  # horizon-migrate and postgres-init run once and exit
    sleep 2
  done
  echo "Not all containers became healthy in time:"; "$@" ps; return 1
}

report() {  # mode
  local admin_pw demo
  admin_pw=$(grep '^SEED_ADMIN_PASSWORD=' "$ENV_FILE" | cut -d= -f2)
  demo=$DEMO_MODE
  cat <<MSG

  Everything is running in Docker ($1):
    Horizon   http://localhost:3000   admin: admin@horizon.local / $admin_pw
    HIRO      http://localhost:8001   (the hiro project; a card opens /runs/<run id>)
    HIPPO     http://localhost:8002   (the hippo project; a card opens /runs/<run id>)
    HORSE     http://localhost:8003   (the horse project: old vs new policy; a card opens /runs/<run id>)
    HARE      http://localhost:8005   (the hare project: customer questions; a card opens /runs/<run id>)
    The database      localhost:5433, database horizon, one schema per app (make db; logins in the README)
    MAIL      the mailhandler project: Reset demo sends its data/demo_mails (make logs s=mailhandler)
MSG
  [ "$1" = "development" ] && echo "  Horizon's code changes reload by themselves (next dev); the AI apps' projects are rebuilt by make dev."
  [ "$demo" = "true" ] && echo "  Demo mode: log in with one click, then press 'Reset demo' on the board."
  [ "$demo" != "true" ] && [ "$APPS_DEMO_MODE" = "true" ] && echo "  Demo controls: log in as the admin to Reset demo, Pause, New task now, Fast-forward."
  [ "$(grep '^TEST_DATA=' "$ENV_FILE" | cut -d= -f2)" != "false" ] && echo "  TEST DATA: every page says so (TEST_DATA=true in deploy/docker/.env). Mails: drop .eml files in the mailhandler project's data/mailbox/Inbox."
  echo "  Logs: make logs   Stop: make down   All commands: make help"
}

case "${1:-}" in
  setup) setup_env; add_missing_env; app_db_passwords ;;
  up)
    need_docker; setup_env; add_missing_env; app_db_passwords; demo_mode_from_env; check_ports
    "${BASE[@]}" build || exit 1
    database_first "${BASE[@]}"
    "${BASE[@]}" up -d --remove-orphans || exit 1
    wait_healthy "${BASE[@]}" && report production ;;
  dev)
    need_docker; setup_env; add_missing_env; app_db_passwords; demo_mode_from_env; check_ports
    database_first "${ALL[@]}"
    # -V: fresh node_modules from the image, so a changed package.json takes effect
    "${ALL[@]}" up -d --build --renew-anon-volumes --remove-orphans || exit 1
    wait_healthy "${ALL[@]}" && report development ;;
  down)  need_docker; "${ALL[@]}" down ;;
  logs)  need_docker; "${ALL[@]}" logs -f --tail=50 ${2:-} ;;
  ps)    need_docker; "${ALL[@]}" ps ;;
  reset)
    need_docker
    read -r -p "This stops everything and DELETES all data (tasks, users, mails). Continue? [y/N] " a
    [ "$a" = "y" ] || [ "$a" = "Y" ] || { echo "Cancelled."; exit 0; }
    "${ALL[@]}" down -v ;;
  *) echo "Usage: deploy/docker/stack.sh setup|up|dev|down|logs|ps|reset (normally via make)"; exit 1 ;;
esac
