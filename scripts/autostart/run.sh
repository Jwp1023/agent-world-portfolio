#!/bin/bash
# Started by macOS (launchd) at login. Runs the built Agent World app.
source "$(dirname "$0")/common.sh"
cd "$APP_DIR" || exit 1
echo "[$(date)] Starting Agent World from $APP_DIR"
# Only this Mac can connect directly; your phone reaches it privately through
# Tailscale (npm run phone), never over the open Wi-Fi network.
exec node "$APP_DIR/node_modules/next/dist/bin/next" start -H 127.0.0.1 -p "$PORT"
