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
    -e "s|^HIRO_DB_PASSWORD=.*|HIRO_DB_PASSWORD=$(random)|" \
    -e "s|^HIPPO_DB_PASSWORD=.*|HIPPO_DB_PASSWORD=$(random)|" \
    -e "s|^HARE_DB_PASSWORD=.*|HARE_DB_PASSWORD=$(random)|" \
    -e "s|^HORSE_DB_PASSWORD=.*|HORSE_DB_PASSWORD=$(random)|" \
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
  grep -q '^HIRO_DB_PASSWORD=' "$ENV_FILE" || {
    printf '\n# HIRO database (hiro-db)\nHIRO_DB_PASSWORD=%s\n' "$(random)" >> "$ENV_FILE"
    echo "Added HIRO_DB_PASSWORD to $ENV_FILE"
  }
  grep -q '^HIPPO_DB_PASSWORD=' "$ENV_FILE" || {
    printf '\n# HIPPO is the hippo project (HIPPO_PROJECT_DIR, default ../hippo); its database (hippo-db)\nHIPPO_DB_PASSWORD=%s\n' "$(random)" >> "$ENV_FILE"
    echo "Added HIPPO_DB_PASSWORD to $ENV_FILE"
  }
  grep -q '^HARE_DB_PASSWORD=' "$ENV_FILE" || {
    printf '\n# HARE is the hare project (HARE_PROJECT_DIR, default ../hare); its database (hare-db)\nHARE_DB_PASSWORD=%s\n' "$(random)" >> "$ENV_FILE"
    echo "Added HARE_DB_PASSWORD to $ENV_FILE"
  }
  grep -q '^HORSE_DB_PASSWORD=' "$ENV_FILE" || {
    printf '\n# HORSE is the horse project (HORSE_PROJECT_DIR, default ../horse); its database (horse-db)\nHORSE_DB_PASSWORD=%s\n' "$(random)" >> "$ENV_FILE"
    echo "Added HORSE_DB_PASSWORD to $ENV_FILE"
  }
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

# Volumes created by root-run containers (make dev, or older versions) are handed
# back to the user each production container runs as (safe to repeat).
fix_volume_owners() {
  local spec vol image uid
  for spec in "horizon-data:horizon-dashboard-migrate:1000"; do
    vol="horizon_${spec%%:*}"; image=$(echo "$spec" | cut -d: -f2); uid=${spec##*:}
    docker volume inspect "$vol" >/dev/null 2>&1 || continue
    docker run --rm --user root --entrypoint chown -v "$vol:/data" "$image" -R "$uid:$uid" /data
  done
}

wait_healthy() {  # compose command...
  echo "Waiting for the containers to be healthy (the first start takes a little longer)..."
  for _ in $(seq 1 150); do
    local healthy; healthy=$("$@" ps --format '{{.Service}}={{.Health}}' 2>/dev/null | grep -c "=healthy")
    if [ "$healthy" -ge 18 ]; then return 0; fi  # horizon-migrate runs once and exits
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
    HIRO's database   localhost:5433, user hiro, database hiro (make hiro-db; password in deploy/docker/.env)
    HIPPO     http://localhost:8002   (the hippo project; a card opens /runs/<run id>)
    HIPPO's database  localhost:5434, user hippo, database hippo (make hippo-db)
    HORSE     http://localhost:8003   (the horse project: old vs new policy; a card opens /runs/<run id>)
    HORSE's database  localhost:5436, user horse, database horse (make horse-db)
    HARE      http://localhost:8005   (the hare project: customer questions; a card opens /runs/<run id>)
    HARE's database   localhost:5435, user hare, database hare (make hare-db)
    MAIL      the mailhandler project: Reset demo sends its data/demo_mails (make logs s=mailhandler)
MSG
  [ "$1" = "development" ] && echo "  Horizon's code changes reload by themselves (next dev); the AI apps' projects are rebuilt by make dev."
  [ "$demo" = "true" ] && echo "  Demo mode: log in with one click, then press 'Reset demo' on the board."
  [ "$(grep '^TEST_DATA=' "$ENV_FILE" | cut -d= -f2)" != "false" ] && echo "  TEST DATA: every page says so (TEST_DATA=true in deploy/docker/.env). Mails: drop .eml files in the mailhandler project's data/mailbox/Inbox."
  echo "  Logs: make logs   Stop: make down   All commands: make help"
}

case "${1:-}" in
  setup) setup_env; add_missing_env ;;
  up)
    need_docker; setup_env; add_missing_env; demo_mode_from_env; check_ports
    "${BASE[@]}" build || exit 1
    fix_volume_owners
    "${BASE[@]}" up -d --remove-orphans || exit 1
    wait_healthy "${BASE[@]}" && report production ;;
  dev)
    need_docker; setup_env; add_missing_env; demo_mode_from_env; check_ports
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
