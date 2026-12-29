#!/usr/bin/env bash
# Installs Orbit's dependencies inside this folder and builds the interface.
# Safe to run again after an update. It never touches your data.
# With --ai it also installs search by meaning, which needs about 1 GB.
. "$(dirname "$0")/common.sh"

EXTRAS=dev
case "${1:-}" in
  "") ;;
  --ai) EXTRAS=dev,semantic ;;
  *) echo "Usage: setup.sh [--ai]" >&2; exit 2 ;;
esac

PYTHON=""
for candidate in python3.12 python3.13; do
  if command -v "$candidate" >/dev/null; then PYTHON="$candidate"; break; fi
done
if [ -z "$PYTHON" ]; then
  echo "Orbit needs Python 3.12 or 3.13. Install it with \"brew install python@3.12\", or from python.org" >&2; exit 1
fi
if ! command -v npm >/dev/null; then
  echo "Orbit needs Node.js 22 or newer. Install it with \"brew install node\", or from nodejs.org" >&2; exit 1
fi

echo "Installing the Python packages…"
[ -x "$PY" ] || "$PYTHON" -m venv "$ROOT/backend/.venv"
"$PY" -m pip install --quiet --disable-pip-version-check -e "$ROOT/backend[$EXTRAS]"

echo "Installing the interface packages…"
if [ -z "${NPM_CONFIG_REGISTRY:-}" ] && [ "$(npm config get registry)" = "https://registry.npmjs.org/" ] &&
  ! curl -sf -m 10 -o /dev/null https://registry.npmjs.org/react/latest; then
  # Some networks block npm. The lockfile's checksums still verify every package.
  echo "npm's registry isn't answering, so Yarn's public mirror of it is used instead."
  export NPM_CONFIG_REGISTRY="https://registry.yarnpkg.com/"
fi
(cd "$ROOT/frontend" && npm ci --no-progress --loglevel=error)

echo "Building the interface…"
(cd "$ROOT/frontend" && npm run build --silent >/dev/null)

if orbit_pid >/dev/null; then
  echo "Orbit is ready. It is still running the version from before: restart it with"
  echo "./scripts/stop.sh and then ./scripts/start.sh"
else
  echo "Orbit is ready. Start it with ./scripts/start.sh"
fi
