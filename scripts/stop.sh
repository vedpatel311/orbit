#!/usr/bin/env bash
# Stops Orbit and waits until everything is written to disk.
. "$(dirname "$0")/common.sh"
if ! pid="$(orbit_pid)"; then
  echo "Orbit isn't running."; rm -f "$PID_FILE"; exit 0
fi
kill "$pid"
for _ in $(seq 1 60); do
  if ! kill -0 "$pid" 2>/dev/null; then rm -f "$PID_FILE"; echo "Orbit stopped."; exit 0; fi
  sleep 0.25
done
echo "Orbit (process $pid) is still shutting down. Try again in a moment." >&2
exit 1
