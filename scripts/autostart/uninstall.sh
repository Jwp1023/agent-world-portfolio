#!/bin/bash
# Stops Agent World and turns off starting it at login. Your code stays put.
source "$(dirname "$0")/common.sh"
require_mac

stop_service
rm -f "$PLIST"
say "✅ Agent World is stopped and won't start at login anymore."
say "   Your Agent-World folder wasn't touched. To turn auto-start back on: npm run autostart"
