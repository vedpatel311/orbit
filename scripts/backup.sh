#!/usr/bin/env bash
# Saves a verified backup of all Orbit data.
. "$(dirname "$0")/common.sh"
need_setup
cli backup
