#!/usr/bin/env bash
# Starts Horizon, the three AI applications and the fake mail handler together.
#   npm run demo:start
#
# Before starting, it stops whatever is still running on the demo's ports
# (3000, 8001-8004), including an earlier demo:start that was left running or
# suspended with Ctrl+Z, so every run starts clean. Ctrl+C stops everything.
set -u
cd "$(dirname "$0")/.."

PORTS=(3000 8001 8002 8003 8004)

if ! command -v uv >/dev/null 2>&1; then
  echo "uv is needed for the AI applications: https://docs.astral.sh/uv/ (brew install uv)"; exit 1
fi
for app in hiro hippo horse mailhandler; do
  if [ ! -f "ai-applications/$app/.env" ]; then
    echo "ai-applications/$app/.env is missing. Run 'npm run demo:setup' first."; exit 1
  fi
done

listeners() { lsof -ti ":$1" -sTCP:LISTEN 2>/dev/null; }

# Stops processes: wakes them first (a suspended process can't react), asks them
# to stop, and forces them after 5 seconds.
stop_pids() {
  local pids="$*"
  [ -z "$pids" ] && return
  kill -CONT $pids 2>/dev/null
  kill -TERM $pids 2>/dev/null
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    local alive=""
    for p in $pids; do kill -0 "$p" 2>/dev/null && alive="$alive $p"; done
    [ -z "$alive" ] && return
    sleep 0.5
  done
  kill -KILL $pids 2>/dev/null
}

free_ports() {
  for port in "${PORTS[@]}"; do
    local pids
    pids=$(listeners "$port" | tr '\n' ' ')
    [ -z "$pids" ] && continue
    for p in $pids; do echo "  port $port: stopping $(ps -p "$p" -o command= 2>/dev/null | cut -c1-70) (pid $p)"; done
    stop_pids $pids
  done
}

# ---- 1. Stop an earlier demo:start session (also a suspended one) with everything it started ----
# A session is recognised by its exact command, "npm run demo:start" or
# "bash scripts/demo-start.sh", never by text that merely contains the name
# (an editor or a shell showing this file must not be touched).
ancestors() { local p=$1; while [ -n "$p" ] && [ "$p" -gt 1 ]; do echo "$p"; p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' '); done; }
descendants() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do echo "$c"; descendants "$c"; done; }
mine=" $(ancestors $$ | tr '\n' ' ') "   # this run and what started it (npm)
old=""
for root in $(ps -ax -o pid=,command= | awk '{ pid=$1; $1=""; sub(/^ +/, ""); sub(/ +$/, "");
    if ($0 == "npm run demo:start" || $0 ~ /^(\/bin\/)?(ba)?sh ([^ ]*\/)?scripts\/demo-start\.sh$/) print pid }'); do
  case "$mine" in *" $root "*) continue ;; esac                       # started this run
  case " $(ancestors "$root" | tr '\n' ' ') " in *" $$ "*) continue ;; esac  # part of this run
  old="$old $root $(descendants "$root" | tr '\n' ' ')"
done
if [ -n "${old// /}" ]; then
  echo "Stopping an earlier demo:start session (pids:$old)"
  stop_pids $old
fi

# ---- 2. Free the demo's ports ----
echo "Freeing ports ${PORTS[*]}..."
free_ports
for port in "${PORTS[@]}"; do
  if [ -n "$(listeners "$port")" ]; then
    echo "Port $port is still in use and could not be freed. Stop it by hand: kill -9 \$(lsof -ti :$port)"; exit 1
  fi
done

# ---- 3. Start everything ----
pids=()
start() {  # name command...
  local name=$1; shift
  ( "$@" 2>&1 | sed -u "s/^/[$name] /" ) &
  pids+=($!)
}
stop() {
  trap - INT TERM
  echo; echo "Stopping..."
  for pid in "${pids[@]}"; do pkill -TERM -P "$pid" 2>/dev/null; kill -TERM "$pid" 2>/dev/null; done
  free_ports >/dev/null   # npm and uv start child processes; make sure nothing keeps our ports
  wait 2>/dev/null
  echo "Stopped."
  exit 0
}
trap stop INT TERM

start HORIZON npm run dev
start HIRO    bash -c "cd ai-applications/hiro  && exec uv run -q hiro"
start HIPPO   bash -c "cd ai-applications/hippo && exec uv run -q hippo"
start HORSE   bash -c "cd ai-applications/horse && exec uv run -q horse"
start MAIL    bash -c "cd ai-applications/mailhandler && exec uv run -q mailhandler"

cat <<MSG

  Horizon  http://localhost:3000
  HIRO     http://localhost:8001
  HIPPO    http://localhost:8002
  HORSE    http://localhost:8003
  MAIL     http://localhost:8004  (fake mail handler: a new mail about every 30 s → the apps' inboxes)
  Press Ctrl+C to stop everything.

MSG
wait
