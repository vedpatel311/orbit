# Shared by Orbit's scripts. Sourced, not run.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="$ROOT/backend/.venv/bin/python"
RUN_DIR="$ROOT/.run"
if [ -f "$ROOT/.env" ]; then set -a; . "$ROOT/.env"; set +a; fi
export ORBIT_PORT="${ORBIT_PORT:-8765}"
URL="http://localhost:$ORBIT_PORT"
PID_FILE="$RUN_DIR/orbit-$ORBIT_PORT.pid"

need_setup() {
  if [ ! -x "$PY" ] || [ ! -f "$ROOT/frontend/dist/index.html" ]; then
    echo "Orbit isn't set up yet. Run ./scripts/setup.sh first." >&2
    exit 1
  fi
}

open_url() {
  if command -v open >/dev/null; then open "$1"
  elif command -v xdg-open >/dev/null; then xdg-open "$1" >/dev/null 2>&1 || true
  else echo "Open $1 in your browser."; fi
}

cli() { (cd "$ROOT/backend" && "$PY" -m app.cli "$@"); }

# The recorded process, but only if it is still Orbit and not a reused process id.
orbit_pid() {
  [ -f "$PID_FILE" ] || return 1
  local pid; pid="$(cat "$PID_FILE")"
  ps -p "$pid" -o command= 2>/dev/null | grep -q "app.cli serve" && echo "$pid"
}
