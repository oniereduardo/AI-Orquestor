#!/usr/bin/env bash
# Detiene backend y frontend arrancados con start.sh.
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ORCH_ROOT="${ORCH_ROOT:-$HOME/.ai-orchestrator}"
for svc in backend frontend; do
  pidfile="$ORCH_ROOT/logs/$svc.pid"
  if [[ -f "$pidfile" ]]; then
    pid="$(cat "$pidfile")"
    pkill -P "$pid" 2>/dev/null || true
    kill "$pid" 2>/dev/null && echo "✓ $svc detenido" || echo "• $svc no estaba corriendo"
    rm -f "$pidfile"
  fi
done
# Por si se arrancaron a mano
pkill -f "uvicorn app.main:app --host 127.0.0.1 --port 8000" 2>/dev/null || true
pkill -f "$APP/frontend/node_modules/.bin/vite" 2>/dev/null || true
# Espera a que los puertos queden libres (uvicorn tarda en cerrar las conexiones SSE abiertas).
for port in 8000 5173; do
  for _ in $(seq 1 20); do lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.5; done
  pids=$(lsof -tiTCP:$port -sTCP:LISTEN 2>/dev/null)
  [[ -n "$pids" ]] && { kill -9 $pids 2>/dev/null; echo "• puerto $port forzado a cerrar"; }
done
true
