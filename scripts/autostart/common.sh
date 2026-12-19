# Shared settings for the Agent World auto-start scripts (macOS only).

LABEL="com.agentworld.app"
PORT=3000
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_FILE="$HOME/Library/Logs/AgentWorld.log"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DOMAIN="gui/$(id -u)"

# Places Homebrew, Node and Claude Code are usually installed on a Mac.
export PATH="$HOME/.local/bin:$HOME/.claude/local:/opt/homebrew/bin:/usr/local/bin:$PATH"

say() { printf '\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\033[31m%s\033[0m\n' "$*" >&2; exit 1; }

require_mac() {
  [ "$(uname)" = "Darwin" ] || fail "These auto-start scripts only work on a Mac."
}

is_installed() { [ -f "$PLIST" ]; }

service_loaded() { launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; }

stop_service() {
  launchctl bootout "$DOMAIN/$LABEL" >/dev/null 2>&1 || true
  # bootout returns before the service is fully gone; wait so a quick
  # restart doesn't fail with "Operation already in progress" (exit 37).
  for _ in $(seq 1 10); do
    service_loaded || return 0
    sleep 1
  done
}

start_service() {
  for _ in $(seq 1 5); do
    if service_loaded; then
      launchctl kickstart -k "$DOMAIN/$LABEL" && return 0
    else
      launchctl bootstrap "$DOMAIN" "$PLIST" 2>/dev/null && return 0
    fi
    sleep 2
  done
  fail "Couldn't start the Agent World service. Look at the log: tail -50 \"$LOG_FILE\""
}

port_in_use() { lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; }

wait_until_up() {
  for _ in $(seq 1 30); do
    if curl -s -o /dev/null "http://127.0.0.1:$PORT"; then return 0; fi
    sleep 1
  done
  return 1
}

build_app() {
  say "Installing the app's parts (npm install)…"
  (cd "$APP_DIR" && npm install --no-fund --no-audit) || fail "npm install failed. See the messages above."
  say "Building Agent World (npm run build)…"
  (cd "$APP_DIR" && npm run build) || fail "The build failed. See the messages above."
}
