# Instalador de Spec2Ship AI Assistant para Windows (PowerShell 5.1 o superior).
#
#   irm https://raw.githubusercontent.com/oniereduardo/Spec2Ship-AI-Assistant/main/install.ps1 | iex
#
# Variables opcionales: $env:ORCH_ROOT (carpeta de datos, por defecto %USERPROFILE%\.ai-orchestrator),
# $env:ORCH_REPO (repositorio), $env:ORCH_BRANCH (rama, por defecto main), $env:ORCH_PORT (puerto, se guarda en
# config.json), $env:ORCH_NO_START=1.
$ErrorActionPreference = 'Stop'

$Root   = if ($env:ORCH_ROOT) { $env:ORCH_ROOT } else { Join-Path $env:USERPROFILE '.ai-orchestrator' }
$Repo   = if ($env:ORCH_REPO) { $env:ORCH_REPO } else { 'https://github.com/oniereduardo/Spec2Ship-AI-Assistant.git' }
$Branch = if ($env:ORCH_BRANCH) { $env:ORCH_BRANCH } else { 'main' }
$App    = Join-Path $Root 'app'

function Fail($msg) { Write-Host "✗ $msg" -ForegroundColor Red; exit 1 }
# Ejecuta un paso sin ruido; si falla, enseña el final de su salida y dónde está completa. Con 'Stop', PowerShell 5.1
# convierte cualquier línea de stderr redirigida (avisos de pip o npm) en error: se relaja solo durante el comando.
function Step($What, [scriptblock]$Block) {
  $log = Join-Path ([System.IO.Path]::GetTempPath()) ("s2s-install-" + [guid]::NewGuid().ToString('N') + '.log')
  $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'; $global:LASTEXITCODE = 0
  try { & $Block *> $log; $code = $LASTEXITCODE } finally { $ErrorActionPreference = $prev }
  if ($code -ne 0) { Get-Content $log -Tail 30 | ForEach-Object { Write-Host $_ }; Fail "Falló: $What (salida completa en $log)" }
  Remove-Item $log -ErrorAction SilentlyContinue
}
function Need($cmd, $hint) { if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Fail "Falta $cmd. $hint" } }

Write-Host "🛰  Instalando Spec2Ship AI Assistant en $Root"

# --- Requisitos -------------------------------------------------------------
Need git 'Instálalo desde https://git-scm.com'
Need node 'Instala Node.js 18 o superior (https://nodejs.org)'
Need npm 'Viene con Node.js (https://nodejs.org)'
$Py = if (Get-Command py -ErrorAction SilentlyContinue) { 'py' } elseif (Get-Command python -ErrorAction SilentlyContinue) { 'python' } else { $null }
if (-not $Py) { Fail 'Instala Python 3.11 o superior (https://www.python.org/downloads/) marcando «Add python.exe to PATH».' }
& $Py -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)"; if ($LASTEXITCODE -ne 0) { Fail 'Hace falta Python 3.11 o superior.' }
node -e "process.exit(parseInt(process.versions.node) >= 18 ? 0 : 1)"; if ($LASTEXITCODE -ne 0) { Fail 'Hace falta Node.js 18 o superior.' }

# --- Código -----------------------------------------------------------------
New-Item -ItemType Directory -Force -Path $Root | Out-Null
if (Test-Path (Join-Path $App '.git')) {
  Write-Host '→ Actualizando el código existente…'
  git -C $App fetch --quiet origin $Branch; git -C $App checkout --quiet $Branch; git -C $App pull --ff-only --quiet
} elseif (Test-Path $App) {
  Fail "$App existe y no es un repositorio git; muévelo o bórralo antes de instalar."
} else {
  Write-Host '→ Descargando el código…'
  Step 'git clone' { git clone --quiet --branch $Branch $Repo $App }
}

# --- Dependencias -----------------------------------------------------------
Write-Host '→ Preparando el backend (Python)…'
$Venv = Join-Path $App 'backend\.venv'
if (-not (Test-Path (Join-Path $Venv 'Scripts\python.exe'))) { Step 'python -m venv' { & $Py -m venv $Venv } }
$VPy = Join-Path $Venv 'Scripts\python.exe'
Step 'pip install --upgrade pip' { & $VPy -m pip install --upgrade pip }
Step 'pip install -r requirements.txt' { & $VPy -m pip install -r (Join-Path $App 'backend\requirements.txt') }

Write-Host '→ Compilando el panel web…'
$Front = Join-Path $App 'frontend'
Step 'npm ci' { npm --prefix $Front ci --no-audit --no-fund }
Step 'npm run build' { npm --prefix $Front run build }

# --- Lanzadores en la carpeta de datos -------------------------------------
$Bin = Join-Path $Root 'bin'; New-Item -ItemType Directory -Force -Path $Bin | Out-Null
Set-Content -Encoding ASCII -Path (Join-Path $Bin 'orch.cmd') -Value ("@echo off`r`n" +
  "if not defined ORCH_ROOT set `"ORCH_ROOT=%~dp0..`"`r`n" +
  "`"%~dp0..\app\backend\.venv\Scripts\python.exe`" `"%~dp0..\app\bin\orch`" %*")
Set-Content -Encoding ASCII -Path (Join-Path $Bin 'orch-test.cmd') -Value ("@echo off`r`n" +
  "setlocal`r`n" +
  "pushd `"%~dp0..\app\backend`" && `".venv\Scripts\python.exe`" -m pytest -q -p no:cacheprovider tests`r`n" +
  "set ERR=%ERRORLEVEL%`r`n" +
  "popd`r`n" +
  "if not %ERR%==0 exit /b %ERR%`r`n" +
  "pushd `"%~dp0..\app\frontend`" && npm test`r`n" +
  "set ERR=%ERRORLEVEL%`r`n" +
  "popd`r`n" +
  "exit /b %ERR%")
foreach ($f in 'start.ps1', 'stop.ps1') {
  Set-Content -Encoding UTF8 -Path (Join-Path $Root $f) -Value ("# Lanzador: el código vive en $App.`r`n" +
    "if (-not `$env:ORCH_ROOT) { `$env:ORCH_ROOT = `$PSScriptRoot }`r`n" +
    "& (Join-Path `$PSScriptRoot 'app\$f') @args")
}
$StartPs1 = Join-Path $Root 'start.ps1'
if ($env:ORCH_PORT) {
  $cfgPath = Join-Path $Root 'config.json'
  $cfg = if (Test-Path $cfgPath) { Get-Content -Raw -Encoding UTF8 $cfgPath | ConvertFrom-Json } else { [pscustomobject]@{} }
  $cfg | Add-Member -Force -NotePropertyName port -NotePropertyValue ([int]$env:ORCH_PORT)
  $cfg | ConvertTo-Json -Depth 20 | Set-Content -Encoding UTF8 $cfgPath
  Write-Host "→ Puerto $($env:ORCH_PORT) guardado en $cfgPath"
}

# --- PATH (usuario) --------------------------------------------------------
$UserPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if ($null -eq $UserPath) { $UserPath = '' }
if (-not ($UserPath -split ';' | Where-Object { $_ -eq $Bin })) {
  $NewPath = if ($UserPath) { $UserPath.TrimEnd(';') + ";$Bin" } else { $Bin }
  [Environment]::SetEnvironmentVariable('Path', $NewPath, 'User')
  Write-Host "→ Añadido $Bin al PATH del usuario (abre una terminal nueva para usar «orch»)."
}

Write-Host "✓ Spec2Ship AI Assistant $(Get-Content (Join-Path $App 'VERSION')) instalado"
Write-Host "  Código: $App"
Write-Host "  Datos:  $Root"

# --- Arranque ---------------------------------------------------------------
if (-not $env:ORCH_NO_START) {
  $env:ORCH_ROOT = $Root
  & $StartPs1
  $Url = "http://127.0.0.1:$(if ($env:ORCH_PORT) { $env:ORCH_PORT } else { '8000' })/"
  Start-Process $Url
  Write-Host "→ Panel: $Url (el asistente de primer uso te guiará)"
}
