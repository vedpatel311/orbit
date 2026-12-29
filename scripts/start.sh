#!/usr/bin/env bash
# Starts Orbit in the background and opens it. Use --no-open to skip opening it.
. "$(dirname "$0")/common.sh"
need_setup
mkdir -p "$RUN_DIR"

if pid="$(orbit_pid)"; then
  echo "Orbit is already running at $URL"
else
  if command -v lsof >/dev/null && lsof -nP -iTCP:"$ORBIT_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Port $ORBIT_PORT is used by another program. Set ORBIT_PORT in .env to change it." >&2
    exit 1
  fi
  cd "$ROOT/backend"
  nohup "$PY" -m app.cli serve >"$RUN_DIR/orbit.out" 2>&1 &
  echo $! >"$PID_FILE"
  for _ in $(seq 1 60); do
    if cli health >/dev/null 2>&1; then break; fi
    if ! orbit_pid >/dev/null; then break; fi
    sleep 0.25
  done
  if ! cli health; then
    echo "Orbit didn't start. The reason should be in $RUN_DIR/orbit.out" >&2
    exit 1
  fi
fi
[ "${1:-}" = "--no-open" ] || open_url "$URL"
