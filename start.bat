@echo off
REM Levanta backend (FastAPI :8000) y frontend (Vite :5173) en segundo plano (Windows).
setlocal
set ROOT=%~dp0
if not exist "%ROOT%logs" mkdir "%ROOT%logs"

cd /d "%ROOT%backend"
if not exist ".venv\Scripts\uvicorn.exe" (
  echo Creando entorno Python...
  python -m venv .venv
  .venv\Scripts\pip install -q -r requirements.txt
)
start "ai-orchestrator-backend" /B cmd /c ".venv\Scripts\uvicorn app.main:app --host 127.0.0.1 --port 8000 > ""%ROOT%logs\backend.log"" 2>&1"
echo Backend  - http://localhost:8000

if "%1"=="--api" goto end
cd /d "%ROOT%frontend"
if not exist "node_modules" call npm install --no-audit --no-fund
start "ai-orchestrator-frontend" /B cmd /c "npm run dev > ""%ROOT%logs\frontend.log"" 2>&1"
echo Frontend - http://localhost:5173

:end
endlocal
