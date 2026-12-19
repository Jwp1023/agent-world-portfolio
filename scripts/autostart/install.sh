#!/bin/bash
# Makes Agent World start by itself in the background whenever you log in.
set -e
source "$(dirname "$0")/common.sh"
require_mac

case "$APP_DIR" in
  "$HOME/Desktop"*|"$HOME/Documents"*|"$HOME/Downloads"*)
    fail "Agent World is in your Desktop, Documents or Downloads folder ($APP_DIR).
macOS blocks background apps from reading those folders. Move the Agent-World
folder to your home folder (for example: mv \"$APP_DIR\" ~/Agent-World),
then run this again from there." ;;
esac

NODE_BIN="$(command -v node || true)"
[ -n "$NODE_BIN" ] || fail "Node.js isn't installed. Run: brew install node"
CLAUDE_BIN="$(command -v claude || true)"
[ -n "$CLAUDE_BIN" ] || say "Note: Claude Code wasn't found. The bots will only work with an API key in .env.local."

stop_service
if port_in_use; then
  fail "Something is already using port $PORT. If 'npm run dev' is running in a
Terminal window, click that window, press Control + C, then run this again."
fi

build_app

say "Setting Agent World to start when you log in…"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
SERVICE_PATH="$(dirname "$NODE_BIN"):${CLAUDE_BIN:+$(dirname "$CLAUDE_BIN"):}/usr/bin:/bin:/usr/sbin:/sbin"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$APP_DIR/scripts/autostart/run.sh</string>
  </array>
  <key>WorkingDirectory</key><string>$APP_DIR</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$SERVICE_PATH</string>
    <key>HOME</key><string>$HOME</string>
    <key>NODE_ENV</key><string>production</string>${CLAUDE_BIN:+
    <key>CLAUDE_PATH</key><string>$CLAUDE_BIN</string>}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$LOG_FILE</string>
  <key>StandardErrorPath</key><string>$LOG_FILE</string>
</dict>
</plist>
PLIST

start_service
say "Starting it up…"
if wait_until_up; then
  say "✅ Agent World is running at http://localhost:$PORT"
  say "   It will start by itself every time you log in. You can close Terminal."
  open "http://localhost:$PORT" >/dev/null 2>&1 || true
else
  fail "Agent World didn't start. Look at the log for clues:
  tail -50 \"$LOG_FILE\""
fi
