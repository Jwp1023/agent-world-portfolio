#!/bin/bash
# Shows whether Agent World is running, plus the last lines of its log.
source "$(dirname "$0")/common.sh"
require_mac

if ! is_installed; then
  say "Auto-start is off. Turn it on with: npm run autostart"
  exit 0
fi
if curl -s -o /dev/null "http://127.0.0.1:$PORT"; then
  say "✅ Agent World is running at http://localhost:$PORT"
else
  say "⚠️  Auto-start is on, but Agent World isn't answering right now."
fi
echo
say "Last lines of the log ($LOG_FILE):"
tail -20 "$LOG_FILE" 2>/dev/null || echo "(no log yet)"
