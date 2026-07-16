#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# scripts/stop.sh — Gracefully stop AskBob-LightSimulator
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PID_FILE="$PROJECT_DIR/.askbob.pid"

if [[ ! -f "$PID_FILE" ]]; then
  echo "ℹ️  AskBob-LightSimulator is not running (no PID file found)."
  exit 0
fi

PID=$(cat "$PID_FILE")

if kill -0 "$PID" 2>/dev/null; then
  echo "🛑  Stopping AskBob-LightSimulator (PID $PID)…"
  kill -TERM "$PID"

  # Wait up to 5 seconds for graceful exit
  for i in {1..10}; do
    sleep 0.5
    if ! kill -0 "$PID" 2>/dev/null; then
      break
    fi
  done

  # Force kill if still running
  if kill -0 "$PID" 2>/dev/null; then
    echo "⚠️  Process did not exit gracefully — forcing kill."
    kill -KILL "$PID" 2>/dev/null || true
  fi

  echo "  ✅  AskBob-LightSimulator stopped."
else
  echo "ℹ️  Process $PID is no longer running."
fi

rm -f "$PID_FILE"
