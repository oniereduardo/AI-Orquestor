# Arranca el backend de Spec2Ship AI Assistant en segundo plano (Windows). Sirve también el panel compilado.
#   .\start.ps1          solo backend → http://127.0.0.1:$env:ORCH_PORT (por defecto 8000)
#   .\start.ps1 -Dev     además el servidor de desarrollo del panel (Vite, :5173)
param([switch]$Dev, [switch]$Api)
$ErrorActionPreference = 'Stop'
$App = $PSScriptRoot
. (Join-Path $App 'bin\_env.ps1')
$Logs = Join-Path $env:ORCH_ROOT 'logs'; New-Item -ItemType Directory -Force -Path $Logs | Out-Null

$Backend = Join-Path $App 'backend'
$Uvicorn = Join-Path $Backend '.venv\Scripts\uvicorn.exe'
if (-not (Test-Path $Uvicorn)) {
  Write-Host '→ Creando entorno Python…'
  $py = if (Get-Command py -ErrorAction SilentlyContinue) { 'py' } else { 'python' }
  & $py -m venv (Join-Path $Backend '.venv')
  & (Join-Path $Backend '.venv\Scripts\python.exe') -m pip install -q -r (Join-Path $Backend 'requirements.txt')
}

if (Test-OrchHealth) {
  Write-Host "• Backend ya escuchando en :$($env:ORCH_PORT)"
} else {
  $proc = Start-Process -WindowStyle Hidden -PassThru -FilePath $Uvicorn `
    -ArgumentList 'app.main:app', '--host', '127.0.0.1', '--port', $env:ORCH_PORT, '--timeout-graceful-shutdown', '3' `
    -WorkingDirectory $Backend -RedirectStandardOutput (Join-Path $Logs 'backend.log') -RedirectStandardError (Join-Path $Logs 'backend.err.log')
  Set-Content -Path (Join-Path $Logs 'backend.pid') -Value $proc.Id
  Write-Host "✓ Backend  → http://127.0.0.1:$($env:ORCH_PORT)  (docs: /docs)"
}

if ($Dev) {
  Push-Location (Join-Path $App 'frontend')
  if (-not (Test-Path 'node_modules')) { npm install --no-audit --no-fund | Out-Null }
  $fe = Start-Process -WindowStyle Hidden -PassThru -FilePath 'cmd.exe' -ArgumentList '/c', 'npm run dev' `
    -RedirectStandardOutput (Join-Path $Logs 'frontend.log') -RedirectStandardError (Join-Path $Logs 'frontend.err.log')
  Set-Content -Path (Join-Path $Logs 'frontend.pid') -Value $fe.Id
  Pop-Location
  Write-Host '✓ Frontend → http://localhost:5173'
}

for ($i = 0; $i -lt 20; $i++) { if (Test-OrchHealth 1) { break }; Start-Sleep -Milliseconds 500 }
if (Test-OrchHealth) { Write-Host '✓ API saludable' } else { Write-Host "✗ La API no respondió; revisa $Logs\backend.err.log"; exit 1 }
