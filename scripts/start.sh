#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# scripts/start.sh — Install (first time) and launch AskBob-LightSimulator web server
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PID_FILE="$PROJECT_DIR/.askbob.pid"
LOG_FILE="$PROJECT_DIR/.askbob.log"
STAMP_FILE="$PROJECT_DIR/node_modules/.install-stamp"
PORT="${PORT:-3747}"

echo ""
echo "  ╔══════════════════════════════════════════╗"
echo "  ║   AskBob-LightSimulator — IBM Bob App    ║"
echo "  ╚══════════════════════════════════════════╝"
echo ""

# ── Guard: already running? ───────────────────────────────────────────────────
if [[ -f "$PID_FILE" ]]; then
  PID=$(cat "$PID_FILE")
  if kill -0 "$PID" 2>/dev/null; then
    echo "  ⚠️  AskBob-LightSimulator is already running (PID $PID)."
    echo "     Open: http://127.0.0.1:${PORT}"
    echo "     Stop: ./scripts/stop.sh"
    echo ""
    exit 0
  else
    rm -f "$PID_FILE"
  fi
fi

# ── Auto-install dependencies ─────────────────────────────────────────────────
needs_install=false

if [[ ! -d "$PROJECT_DIR/node_modules" ]]; then
  needs_install=true
  echo "  📦  node_modules not found — running npm install…"
elif [[ ! -f "$STAMP_FILE" ]]; then
  needs_install=true
  echo "  📦  Install stamp missing — running npm install…"
elif [[ "$PROJECT_DIR/package.json" -nt "$STAMP_FILE" ]]; then
  needs_install=true
  echo "  📦  package.json changed — running npm install…"
fi

if [[ "$needs_install" == true ]]; then
  cd "$PROJECT_DIR"
  npm install --prefer-offline 2>&1 | sed 's/^/  /'
  touch "$STAMP_FILE"
  echo "  ✅  Dependencies installed."
  echo ""
fi

# ── Verify .env exists ────────────────────────────────────────────────────────
if [[ ! -f "$PROJECT_DIR/.env" ]]; then
  echo "  ❌  No .env file found."
  echo "     Create one by running:"
  echo "       cp .env.example .env"
  echo "     Then open .env and set your BOBSHELL_API_KEY."
  echo ""
  exit 1
fi

# ── Free port if occupied ─────────────────────────────────────────────────────
if lsof -ti tcp:"$PORT" &>/dev/null; then
  echo "  ⚠️  Port $PORT is in use — clearing stale process…"
  lsof -ti tcp:"$PORT" | xargs kill -9 2>/dev/null || true
  sleep 0.5
fi

# ── Launch server in background ───────────────────────────────────────────────
cd "$PROJECT_DIR"

node server.js > "$LOG_FILE" 2>&1 &
APP_PID=$!
echo "$APP_PID" > "$PID_FILE"
disown $APP_PID 2>/dev/null || true

# Wait briefly and confirm the server started
sleep 1
if ! kill -0 "$APP_PID" 2>/dev/null; then
  echo "  ❌  Server failed to start. Check logs:"
  cat "$LOG_FILE"
  rm -f "$PID_FILE"
  exit 1
fi

echo "  ✅  AskBob-LightSimulator started  (PID $APP_PID)"
echo "  🌐  Open in browser: http://127.0.0.1:${PORT}"
echo "  📄  Logs:  $LOG_FILE"
echo "  🛑  Stop:  ./scripts/stop.sh"
echo ""
