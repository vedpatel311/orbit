#!/usr/bin/env bash
# Starts Orbit when you log in to this Mac: login.sh on, off or status. Off unless you run "on".
. "$(dirname "$0")/common.sh"
LABEL="local.orbit.start"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

if [ "$(uname)" != "Darwin" ]; then
  echo "This works on macOS only." >&2
  exit 1
fi

case "${1:-status}" in
  on)
    need_setup
    mkdir -p "$(dirname "$PLIST")" "$RUN_DIR"
    # Python writes it, so that any folder name is escaped correctly.
    "$PY" -c '
import plistlib, sys
label, script, log, target = sys.argv[1:]
with open(target, "wb") as f:
    plistlib.dump({
        "Label": label,
        "ProgramArguments": ["/bin/bash", script, "--no-open"],
        "EnvironmentVariables": {"PATH": "/usr/bin:/bin:/usr/sbin:/sbin"},
        "RunAtLoad": True,
        "AbandonProcessGroup": True,
        "StandardOutPath": log,
        "StandardErrorPath": log,
    }, f)
' "$LABEL" "$ROOT/scripts/start.sh" "$RUN_DIR/login.out" "$PLIST"
    echo "Orbit will start when you log in. Undo this with ./scripts/login.sh off"
    case "$ROOT/" in
      "$HOME/Desktop/"*|"$HOME/Documents/"*|"$HOME/Downloads/"*)
        echo "Orbit is in a folder that macOS protects, so the first start at login may be blocked."
        echo "If it is, $RUN_DIR/login.out says so. Moving Orbit to another folder solves it." ;;
    esac ;;
  off)
    rm -f "$PLIST"
    echo "Orbit no longer starts when you log in. If it is running, it keeps running." ;;
  status)
    if [ -f "$PLIST" ]; then echo "Orbit starts when you log in."
    else echo "Orbit doesn't start when you log in. Switch it on with ./scripts/login.sh on"; fi ;;
  *) echo "Use login.sh on, off or status." >&2; exit 2 ;;
esac
