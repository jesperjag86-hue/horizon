#!/usr/bin/env bash
# Starts Horizon, the three AI applications and the fake mail handler together.
# Ctrl+C stops them all.
#   npm run demo:start
# Anything already running on its port (e.g. your own `npm run dev`) is left alone.
set -u
cd "$(dirname "$0")/.."

if ! command -v uv >/dev/null 2>&1; then
  echo "uv is needed for the AI applications: https://docs.astral.sh/uv/ (brew install uv)"; exit 1
fi
for app in hiro hippo horse; do
  if [ ! -f "ai-applications/$app/.env" ]; then
    echo "ai-applications/$app/.env is missing. Run 'npm run demo:setup' first."; exit 1
  fi
done

pids=()
in_use() { lsof -ti ":$1" -sTCP:LISTEN >/dev/null 2>&1; }
start() {  # name port command...
  local name=$1 port=$2; shift 2
  if in_use "$port"; then
    echo "[$name] port $port is already in use - assuming $name is running, not starting it"
    return
  fi
  ( "$@" 2>&1 | sed -u "s/^/[$name] /" ) &
  pids+=($!)
}
stop() {
  echo; echo "Stopping..."
  for pid in "${pids[@]}"; do pkill -P "$pid" 2>/dev/null; kill "$pid" 2>/dev/null; done
  # uv / npm start child processes; stop what listens on our ports if we started it
  wait 2>/dev/null
  exit 0
}
trap stop INT TERM

start HORIZON 3000 npm run dev
start HIRO  8001 bash -c "cd ai-applications/hiro  && exec uv run -q hiro"
start HIPPO 8002 bash -c "cd ai-applications/hippo && exec uv run -q hippo"
start HORSE 8003 bash -c "cd ai-applications/horse && exec uv run -q horse"
# The fake mail handler has no port: start it unless it is already running.
if pgrep -f "bin/mailhandler" >/dev/null 2>&1; then
  echo "[MAIL] the mail handler is already running, not starting it"
else
  ( bash -c "cd ai-applications/mailhandler && exec uv run -q mailhandler" 2>&1 | sed -u "s/^/[MAIL] /" ) &
  pids+=($!)
fi

cat <<MSG

  Horizon  http://localhost:3000
  HIRO     http://localhost:8001
  HIPPO    http://localhost:8002
  HORSE    http://localhost:8003
  MAIL     fake mail handler: a new mail about every 30 s → the apps' inboxes
           (mailbox: ai-applications/mailhandler/data/mailbox)
  Press Ctrl+C to stop everything this script started.

MSG
wait
