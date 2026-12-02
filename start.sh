#!/usr/bin/env bash
# Arranca el backend de Spec2Ship AI Orquestor en segundo plano (sirve también el panel compilado).
#   ./start.sh          solo backend → http://127.0.0.1:$ORCH_PORT (por defecto 8000)
#   ./start.sh --dev    además el servidor de desarrollo del panel (Vite, :5173)
# --api se acepta por compatibilidad (equivale a la opción por defecto).
# El código vive en este repositorio; los datos del usuario en $ORCH_ROOT (por defecto ~/.ai-orchestrator).
set -euo pipefail
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$APP/bin/_env.sh"
LOGS="$ORCH_ROOT/logs"; mkdir -p "$LOGS"
DEV=0; [[ "${1:-}" == "--dev" ]] && DEV=1

# --- Backend --------------------------------------------------------------
cd "$APP/backend"
if [[ ! -x .venv/bin/uvicorn ]]; then
  echo "→ Creando entorno Python…"
  python3 -m venv .venv && .venv/bin/pip install -q --upgrade pip && .venv/bin/pip install -q -r requirements.txt
fi
if port_in_use "$ORCH_PORT"; then
  echo "• Backend ya escuchando en :$ORCH_PORT"
else
  nohup .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "$ORCH_PORT" --timeout-graceful-shutdown 3 >"$LOGS/backend.log" 2>&1 &
  echo $! >"$LOGS/backend.pid"
  echo "✓ Backend  → http://127.0.0.1:$ORCH_PORT  (docs: /docs)"
fi

# --- Frontend de desarrollo (opcional) -------------------------------------
if [[ $DEV == 1 ]]; then
  cd "$APP/frontend"
  [[ -d node_modules ]] || { echo "→ Instalando dependencias del frontend…"; npm install --no-audit --no-fund >/dev/null; }
  if port_in_use 5173; then
    echo "• Frontend ya escuchando en :5173"
  else
    nohup npm run dev >"$LOGS/frontend.log" 2>&1 &
    echo $! >"$LOGS/frontend.pid"
    echo "✓ Frontend → http://localhost:5173"
  fi
fi

for _ in $(seq 1 20); do curl -fsS "$ORCH_API/api/health" >/dev/null 2>&1 && break; sleep 0.5; done
curl -fsS "$ORCH_API/api/health" >/dev/null 2>&1 && echo "✓ API saludable" || { echo "✗ La API no respondió; revisa $LOGS/backend.log"; exit 1; }
