#!/usr/bin/env bash
# Restores a backup: ./scripts/restore.sh path/to/orbit-….zip
# Checks the backup first, asks before replacing anything, and keeps the replaced data.
. "$(dirname "$0")/common.sh"
need_setup
if [ $# -lt 1 ]; then echo "Usage: ./scripts/restore.sh <backup.zip>" >&2; exit 1; fi
archive="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"; shift
cli restore "$archive" "$@"
