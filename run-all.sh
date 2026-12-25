#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

if [ ! -f ".env" ]; then
  cp ".env.example" ".env"
  echo "[RewindAudit] Created .env from .env.example"
fi

if [ -x "$ROOT/.venv/bin/python" ]; then
  BACKEND_CMD=("$ROOT/.venv/bin/python" -m uvicorn backend.main:app --reload --port 8000)
elif [ -x "$ROOT/.venv/Scripts/python.exe" ]; then
  BACKEND_CMD=("$ROOT/.venv/Scripts/python.exe" -m uvicorn backend.main:app --reload --port 8000)
else
  BACKEND_CMD=(uvicorn backend.main:app --reload --port 8000)
fi

BACKEND_PID=""
FRONTEND_PID=""

cleanup() {
  if [ -n "$FRONTEND_PID" ] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
    kill "$FRONTEND_PID" 2>/dev/null || true
  fi
  if [ -n "$BACKEND_PID" ] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    kill "$BACKEND_PID" 2>/dev/null || true
  fi
  echo "[RewindAudit] Stopped."
}

trap cleanup EXIT INT TERM

echo "[RewindAudit] Starting backend on http://localhost:8000 ..."
"${BACKEND_CMD[@]}" &
BACKEND_PID=$!

echo "[RewindAudit] Starting frontend on http://localhost:3000 ..."
npm --prefix frontend run dev &
FRONTEND_PID=$!

HEALTH_URL="http://localhost:8000/health"
READY=0
for _ in $(seq 1 30); do
  if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
    echo "[RewindAudit] Backend exited unexpectedly." >&2
    exit 1
  fi
  if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 0.5
done

if [ "$READY" -ne 1 ]; then
  echo "[RewindAudit] Timed out waiting for $HEALTH_URL" >&2
  exit 1
fi

echo ""
echo "[RewindAudit] Ready!"
echo "  Frontend : http://localhost:3000"
echo "  Backend  : http://localhost:8000/health"
echo "  API Docs : http://localhost:8000/docs"
echo ""
echo "Press Ctrl+C to stop both services."

wait "$BACKEND_PID" "$FRONTEND_PID"
