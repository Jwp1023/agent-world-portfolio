#!/bin/bash
# Downloads the newest Agent World code, rebuilds it, and restarts it.
set -e
source "$(dirname "$0")/common.sh"
require_mac

say "Downloading the newest code (git pull)…"
(cd "$APP_DIR" && git pull) || fail "git pull failed. See the messages above."

if ! is_installed; then
  say "Auto-start isn't set up yet, so running the installer…"
  exec bash "$APP_DIR/scripts/autostart/install.sh"
fi

stop_service
build_app
start_service
if wait_until_up; then
  say "✅ Agent World is updated and running at http://localhost:$PORT"
else
  fail "Agent World didn't restart. Look at the log: tail -50 \"$LOG_FILE\""
fi
