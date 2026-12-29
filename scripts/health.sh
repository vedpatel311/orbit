#!/usr/bin/env bash
# Reports whether Orbit is running.
. "$(dirname "$0")/common.sh"
need_setup
cli health
