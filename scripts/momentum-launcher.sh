#!/usr/bin/env bash
set -Eeuo pipefail

APP_HOME="${HOME}/.local/opt/momentum"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}/momentum"
STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}/momentum"
APP_BIN="$APP_HOME/bin/momentum-tracker"
BACKEND_DIR="$APP_HOME/backend"
PYTHON="$BACKEND_DIR/.venv/bin/python"
API_PORT=8000
API_URL="http://127.0.0.1:$API_PORT/health"

mkdir -p "$DATA_HOME" "$STATE_HOME"

notify_user() {
  if command -v notify-send >/dev/null 2>&1; then
    notify-send --app-name="Momentum" "Momentum" "$1" >/dev/null 2>&1 || true
  fi
}

fail() {
  notify_user "$1"
  printf 'Momentum: %s\n' "$1" >&2
  exit 1
}

# Prevent accidental duplicate launches from the GNOME application grid.
LOCK_DIR="${XDG_RUNTIME_DIR:-${TMPDIR:-/tmp}}"
exec 9>"$LOCK_DIR/momentum-launcher-${UID:-$(id -u)}.lock"
if ! flock -n 9; then
  notify_user "Momentum is already running."
  exit 0
fi

[[ -x "$APP_BIN" ]] || fail "The Momentum executable is missing. Run the installer again."
[[ -x "$PYTHON" ]] || fail "The local Python environment is missing. Run the installer again."
command -v curl >/dev/null 2>&1 || fail "curl is required to check the local API."

API_LOG="$STATE_HOME/api.log"
APP_LOG="$STATE_HOME/app.log"
API_PID=""

api_is_healthy() {
  curl --silent --fail --max-time 1 "$API_URL" 2>/dev/null     | grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"'
}

cleanup() {
  if [[ -n "$API_PID" ]] && kill -0 "$API_PID" 2>/dev/null; then
    kill -TERM "$API_PID" 2>/dev/null || true
    wait "$API_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Reuse a healthy local API; otherwise start our private FastAPI process.
if ! api_is_healthy; then
  (
    cd "$BACKEND_DIR"
    export MOMENTUM_LEETCODE_CACHE_DB="$DATA_HOME/leetcode-cache.db"
    export PYTHONUNBUFFERED=1
    exec "$PYTHON" -m uvicorn main:app --host 127.0.0.1 --port "$API_PORT" --log-level warning
  ) >>"$API_LOG" 2>&1 </dev/null &
  API_PID=$!

  READY=0
  for _ in {1..40}; do
    if api_is_healthy; then
      READY=1
      break
    fi
    if ! kill -0 "$API_PID" 2>/dev/null; then
      break
    fi
    sleep 0.25
  done

  if [[ "$READY" != 1 ]]; then
    printf '\nMomentum API failed to start. Recent log output:\n' >&2
    tail -n 35 "$API_LOG" >&2 2>/dev/null || true
    notify_user "Momentum's local API failed to start. See ~/.local/state/momentum/api.log"
    exit 1
  fi
fi

# Keep this process in the foreground so closing Momentum also stops the API
# process started by this launcher.
"$APP_BIN" >>"$APP_LOG" 2>&1
