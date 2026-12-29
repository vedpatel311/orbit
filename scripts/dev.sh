#!/usr/bin/env bash
# Development: backend with reload plus the Vite dev server at http://localhost:5173
# Uses its own data folder (.run/dev-data), so your real notes are never touched.
. "$(dirname "$0")/common.sh"
need_setup
export ORBIT_PORT="${ORBIT_DEV_API_PORT:-8766}"
export ORBIT_DATA_DIR="${ORBIT_DEV_DATA_DIR:-$ROOT/.run/dev-data}"
trap 'kill 0' EXIT INT TERM
(cd "$ROOT/backend" && "$PY" -m app.cli serve --reload) &
(cd "$ROOT/frontend" && npm run dev) &
wait
