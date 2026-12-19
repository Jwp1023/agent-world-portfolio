#!/bin/bash
# Makes Agent World reachable from your iPhone, privately, through Tailscale.
# Only devices signed in to your Tailscale account can open it (HTTPS).
# Turn it off again with: npm run phone:off
source "$(dirname "$0")/common.sh"
require_mac

TS="$(command -v tailscale || true)"
[ -z "$TS" ] && [ -x "/Applications/Tailscale.app/Contents/MacOS/Tailscale" ] && TS="/Applications/Tailscale.app/Contents/MacOS/Tailscale"
[ -n "$TS" ] || fail "Tailscale isn't installed on this Mac. Get it from the Mac App Store (search \"Tailscale\") or tailscale.com/download, sign in, then run this again."

"$TS" status >/dev/null 2>&1 || fail "Tailscale is installed but not connected. Open the Tailscale app from the menu bar, sign in, and turn it on. Then run this again."

if [ "${1:-}" = "off" ]; then
  "$TS" serve --https=443 off >/dev/null 2>&1 || true
  say "✅ Phone access is off. Agent World still runs on this Mac at http://localhost:$PORT"
  exit 0
fi

curl -s -o /dev/null "http://127.0.0.1:$PORT" || fail "Agent World isn't running. Run: npm run autostart:update"

say "Sharing Agent World with your own devices on Tailscale…"
say "(The first time, Tailscale may print a link to turn on HTTPS for your account. Open it, click Enable, then run this again.)"
"$TS" serve --bg "http://127.0.0.1:$PORT" || fail "Tailscale couldn't share it. See the message above."

echo
"$TS" serve status
echo
say "✅ On your iPhone: open Tailscale (signed in with the same account), then open the https://… address above in Safari."
say "   Tap Share → Add to Home Screen to get the Agent World app icon. It keeps working after restarts."
