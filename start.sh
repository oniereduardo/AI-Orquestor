#!/usr/bin/env bash
# Levanta backend (FastAPI :8000) y frontend (Vite :5173) en segundo plano.
#   ./start.sh          backend + frontend dev
#   ./start.sh --api    solo backend (sirve también el build del frontend en :8000)
# El código vive en este repositorio; los datos del usuario en $ORCH_ROOT (por defecto ~/.ai-orchestrator).
set -euo pipefail
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export ORCH_ROOT="${ORCH_ROOT:-$HOME/.ai-orchestrator}"
LOGS="$ORCH_ROOT/logs"; mkdir -p "$LOGS"

is_up() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

# --- Backend --------------------------------------------------------------
cd "$APP/backend"
if [[ ! -x .venv/bin/uvicorn ]]; then
  echo "→ Creando entorno Python…"
  python3 -m venv .venv && .venv/bin/pip install -q --upgrade pip && .venv/bin/pip install -q -r requirements.txt
fi
if is_up 8000; then
  echo "• Backend ya escuchando en :8000"
else
  nohup .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 3 >"$LOGS/backend.log" 2>&1 &
  echo $! >"$LOGS/backend.pid"
  echo "✓ Backend  → http://localhost:8000  (docs: /docs)"
fi

# --- Frontend -------------------------------------------------------------
if [[ "${1:-}" != "--api" ]]; then
  cd "$APP/frontend"
  [[ -d node_modules ]] || { echo "→ Instalando dependencias del frontend…"; npm install --no-audit --no-fund >/dev/null; }
  if is_up 5173; then
    echo "• Frontend ya escuchando en :5173"
  else
    nohup npm run dev >"$LOGS/frontend.log" 2>&1 &
    echo $! >"$LOGS/frontend.pid"
    echo "✓ Frontend → http://localhost:5173"
  fi
fi

for _ in $(seq 1 20); do curl -fsS http://127.0.0.1:8000/api/health >/dev/null 2>&1 && break; sleep 0.5; done
curl -fsS http://127.0.0.1:8000/api/health >/dev/null 2>&1 && echo "✓ API saludable" || { echo "✗ La API no respondió; revisa $LOGS/backend.log"; exit 1; }
