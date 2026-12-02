#!/usr/bin/env bash
# Horizon + AI applications in Docker.
#   npm run docker:up      build and start everything (creates docker/.env the first time)
#   npm run docker:logs    follow the logs of all containers
#   npm run docker:ps      show the containers and their health
#   npm run docker:down    stop everything (data is kept)
#   npm run docker:reset   stop everything and DELETE all data (asks first)
set -u
cd "$(dirname "$0")/.."
COMPOSE=(docker compose -f docker/docker-compose.yml --env-file docker/.env)
ENV_FILE=docker/.env
PORTS=(3000 8001 8002 8003 8004)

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
    -e "s|^MAIL_API_KEY=.*|MAIL_API_KEY=hz_mail_$(random)|" \
    -e "s|^SESSION_SECRET=.*|SESSION_SECRET=$(random)|" \
    docker/.env.example > "$ENV_FILE"
}

# The local demo (npm run demo:start) uses the same ports: stop it. Anything else
# on these ports is left alone and reported.
check_ports() {
  local blocked=""
  for port in "${PORTS[@]}"; do
    for pid in $(lsof -ti ":$port" -sTCP:LISTEN 2>/dev/null); do
      local cmd; cmd=$(ps -p "$pid" -o command= 2>/dev/null)
      case "$cmd" in
        *com.docker*|*docker-proxy*|*vpnkit*) ;;  # Docker itself (our own containers)
        *next-server*|*horizon/node_modules*|*ai-applications/*|*demo-start.sh*)
          echo "Port $port is used by the local demo ($(echo "$cmd" | cut -c1-50)); stopping it."
          kill -CONT "$pid" 2>/dev/null; kill "$pid" 2>/dev/null ;;
        *) blocked="$blocked\n  port $port: $(echo "$cmd" | cut -c1-70) (pid $pid)" ;;
      esac
    done
  done
  # stop a local demo:start session too, so it doesn't restart anything
  for p in $(ps -ax -o pid=,command= | awk '{pid=$1; $1=""; sub(/^ +/,""); sub(/ +$/,""); if ($0=="npm run demo:start" || $0 ~ /^(ba)?sh scripts\/demo-start\.sh$/) print pid}'); do
    kill -CONT "$p" 2>/dev/null; kill "$p" 2>/dev/null
  done
  sleep 1
  if [ -n "$blocked" ]; then
    echo -e "These ports are used by other programs; stop them first:$blocked"; exit 1
  fi
}

wait_healthy() {
  echo "Waiting for the containers to be healthy (the first start takes a little longer)..."
  for _ in $(seq 1 90); do
    local states; states=$("${COMPOSE[@]}" ps --format '{{.Service}}={{.Health}}' 2>/dev/null)
    local healthy; healthy=$(echo "$states" | grep -c "=healthy")
    if [ "$healthy" -ge 5 ]; then return 0; fi
    sleep 2
  done
  echo "Not all containers became healthy in time:"; "${COMPOSE[@]}" ps; return 1
}

case "${1:-up}" in
  up)
    need_docker; setup_env; check_ports
    "${COMPOSE[@]}" up -d --build || exit 1
    wait_healthy || exit 1
    admin_pw=$(grep '^SEED_ADMIN_PASSWORD=' "$ENV_FILE" | cut -d= -f2)
    demo=$(grep '^DEMO_MODE=' "$ENV_FILE" | cut -d= -f2)
    cat <<MSG

  Everything is running in Docker:
    Horizon   http://localhost:3000   admin: admin@horizon.local / $admin_pw
    HIRO      http://localhost:8001
    HIPPO     http://localhost:8002
    HORSE     http://localhost:8003
    MAIL      http://localhost:8004   (mail handler)
MSG
    [ "$demo" = "true" ] && echo "  Demo mode: log in with one click, then press 'Reset demo' on the board."
    echo "  Logs: npm run docker:logs   Stop: npm run docker:down"
    ;;
  down)  need_docker; "${COMPOSE[@]}" down ;;
  logs)  need_docker; "${COMPOSE[@]}" logs -f --tail=50 ;;
  ps)    need_docker; "${COMPOSE[@]}" ps ;;
  reset)
    need_docker
    read -r -p "This stops everything and DELETES all data (tasks, users, mails). Continue? [y/N] " a
    [ "$a" = "y" ] || [ "$a" = "Y" ] || { echo "Cancelled."; exit 0; }
    "${COMPOSE[@]}" down -v ;;
  *) echo "Usage: scripts/docker.sh up|down|logs|ps|reset"; exit 1 ;;
esac
