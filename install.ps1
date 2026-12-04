# Instalador de Spec2Ship AI Assistant para Windows (PowerShell 5.1 o superior).
#
#   irm https://raw.githubusercontent.com/oniereduardo/Spec2Ship-AI-Assistant/main/install.ps1 | iex
#
# Variables opcionales: $env:ORCH_ROOT (carpeta de datos, por defecto %USERPROFILE%\.ai-orchestrator),
# $env:ORCH_REPO (repositorio), $env:ORCH_BRANCH (rama, por defecto main), $env:ORCH_PORT (puerto, se guarda en
# config.json), $env:ORCH_NO_START=1, $env:ORCH_NO_PAUSE=1.
#
# Con «irm … | iex» un fallo ya no cierra la ventana: se muestra el error y se vuelve al símbolo del sistema.
# Cada instalación deja un registro en $ORCH_ROOT\logs\install.log y, si un paso falla, su salida completa en
# $ORCH_ROOT\logs\ultimo-paso-fallido.log.
$ErrorActionPreference = 'Stop'

$Root   = if ($env:ORCH_ROOT) { $env:ORCH_ROOT } else { Join-Path $env:USERPROFILE '.ai-orchestrator' }
$Repo   = if ($env:ORCH_REPO) { $env:ORCH_REPO } else { 'https://github.com/oniereduardo/Spec2Ship-AI-Assistant.git' }
$Branch = if ($env:ORCH_BRANCH) { $env:ORCH_BRANCH } else { 'main' }
$App    = Join-Path $Root 'app'
# «irm … | iex» no define $PSCommandPath. En ese modo, si algo falla, no se ejecuta «exit»: la consola sigue abierta.
$script:Piped  = -not $PSCommandPath
$script:LogDir = Join-Path $Root 'logs'
$script:LogFile = Join-Path $script:LogDir 'install.log'

function Fail($msg) { throw $msg }
# Ejecuta un paso sin ruido; si falla, enseña el final de su salida y guarda el registro completo. Con 'Stop',
# PowerShell 5.1 convierte cualquier línea de stderr redirigida (avisos de pip o npm) en error: se relaja solo
# durante el comando.
function Step($What, [scriptblock]$Block) {
  Write-Host "  · $What…"
  $log = Join-Path ([System.IO.Path]::GetTempPath()) ("s2s-install-" + [guid]::NewGuid().ToString('N') + '.log')
  $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'; $global:LASTEXITCODE = 0
  try { & $Block *> $log; $code = $LASTEXITCODE } finally { $ErrorActionPreference = $prev }
  if ($code -ne 0) {
    Get-Content $log -Tail 40 | ForEach-Object { Write-Host $_ }
    $keep = Join-Path $script:LogDir 'ultimo-paso-fallido.log'
    Copy-Item $log $keep -Force -ErrorAction SilentlyContinue
    Remove-Item $log -ErrorAction SilentlyContinue
    throw "Falló: $What. Salida completa en $keep"
  }
  Remove-Item $log -ErrorAction SilentlyContinue
}
function Need($cmd, $hint) { if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Fail "Falta $cmd. $hint" } }
# Windows PowerShell 5.1 escribe BOM con «Set-Content -Encoding UTF8» y el backend lee JSON como UTF-8 sin BOM.
function Write-Utf8NoBom($Path, $Text) {
  [System.IO.File]::WriteAllText($Path, $Text, (New-Object System.Text.UTF8Encoding($false)))
}

function Install-Orch {
  Write-Host "🛰  Instalando Spec2Ship AI Assistant en $Root"

  # --- Requisitos -----------------------------------------------------------
  Need git 'Instálalo desde https://git-scm.com'
  Need node 'Instala Node.js 18 o superior (https://nodejs.org)'
  Need npm 'Viene con Node.js (https://nodejs.org)'
  $Py = if (Get-Command py -ErrorAction SilentlyContinue) { 'py' } elseif (Get-Command python -ErrorAction SilentlyContinue) { 'python' } else { $null }
  if (-not $Py) { Fail 'Instala Python 3.11 o superior (https://www.python.org/downloads/) marcando «Add python.exe to PATH».' }
  & $Py -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)"; if ($LASTEXITCODE -ne 0) { Fail 'Hace falta Python 3.11 o superior.' }
  # En PowerShell 5.1, redirigir stderr de un comando nativo con ErrorActionPreference=Stop puede lanzar un error:
  # se consulta el código de salida con la preferencia relajada.
  $prevEap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  & $Py -c "import venv" 2>$null
  $venvOk = ($LASTEXITCODE -eq 0)
  $ErrorActionPreference = $prevEap
  if (-not $venvOk) { Fail 'Tu Python no incluye el módulo venv; reinstálalo desde https://www.python.org/downloads/.' }
  node -e "process.exit(parseInt(process.versions.node) >= 18 ? 0 : 1)"; if ($LASTEXITCODE -ne 0) { Fail 'Hace falta Node.js 18 o superior.' }

  # --- Código ---------------------------------------------------------------
  New-Item -ItemType Directory -Force -Path $Root | Out-Null
  if (Test-Path (Join-Path $App '.git')) {
    Write-Host '→ Actualizando el código existente…'
    $env:GIT_TERMINAL_PROMPT = '0'
    git -C $App fetch --quiet origin $Branch
    git -C $App checkout --quiet $Branch
    git -C $App pull --ff-only --quiet
    if ($LASTEXITCODE -ne 0) { Fail "No se pudo actualizar el código en $App. Revisa el registro de git y vuelve a intentarlo." }
  } elseif (Test-Path $App) {
    Fail "$App existe y no es un repositorio git. Bórralo o muévelo y vuelve a ejecutar el instalador: Remove-Item -Recurse -Force `"$App`""
  } else {
    Write-Host '→ Descargando el código…'
    # Sin preguntas interactivas: si GitHub pidiera credenciales, el fallo es claro en vez de quedarse colgado.
    $env:GIT_TERMINAL_PROMPT = '0'
    Step 'git clone' { git clone --quiet --branch $Branch $Repo $App }
  }

  # --- Dependencias ---------------------------------------------------------
  Write-Host '→ Preparando el backend (Python)…'
  $Venv = Join-Path $App 'backend\.venv'
  if (-not (Test-Path (Join-Path $Venv 'Scripts\python.exe'))) { Step "crear el entorno Python ($Py)" { & $Py -m venv $Venv } }
  $VPy = Join-Path $Venv 'Scripts\python.exe'
  if (-not (Test-Path $VPy)) { Fail "No se creó el entorno Python en $Venv." }
  Step 'pip install --upgrade pip' { & $VPy -m pip install --upgrade pip }
  Step 'pip install -r requirements.txt' { & $VPy -m pip install -r (Join-Path $App 'backend\requirements.txt') }

  Write-Host '→ Compilando el panel web…'
  $Front = Join-Path $App 'frontend'
  Step 'npm ci' { npm --prefix $Front ci --no-audit --no-fund }
  Step 'npm run build' { npm --prefix $Front run build }

  # --- Lanzadores en la carpeta de datos ------------------------------------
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
    Write-Utf8NoBom $cfgPath ($cfg | ConvertTo-Json -Depth 20)
    Write-Host "→ Puerto $($env:ORCH_PORT) guardado en $cfgPath"
  }

  # --- PATH (usuario) ------------------------------------------------------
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

  # --- Arranque ------------------------------------------------------------
  if (-not $env:ORCH_NO_START) {
    $env:ORCH_ROOT = $Root
    try {
      & $StartPs1
    } catch {
      # El código y las dependencias ya están instalados; que un arranque lento o fallido no parezca una
      # instalación rota ni cierre la ventana.
      Write-Host ''
      Write-Host '⚠ El código quedó instalado, pero el backend no arrancó.' -ForegroundColor Yellow
      Write-Host "  Motivo: $($_.Exception.Message)"
      Write-Host "  Inícialo cuando quieras con: $StartPs1"
      Write-Host "  Registro del backend: $(Join-Path $Root 'logs\backend.err.log')"
      return
    }
    $Url = "http://127.0.0.1:$(if ($env:ORCH_PORT) { $env:ORCH_PORT } else { '8000' })/"
    Start-Process $Url
    Write-Host "→ Panel: $Url (el asistente de primer uso te guiará)"
  }
}

try {
  New-Item -ItemType Directory -Force -Path $Root | Out-Null
  New-Item -ItemType Directory -Force -Path $script:LogDir | Out-Null
  # El registro sobrevive al cierre de la ventana: sirve para diagnosticar el fallo después.
  try { Start-Transcript -Path $script:LogFile -Force | Out-Null } catch { }
  Install-Orch
} catch {
  Write-Host ''
  Write-Host "✗ $($_.Exception.Message)" -ForegroundColor Red
  if (Test-Path $script:LogFile) { Write-Host "  Registro completo: $script:LogFile" }
  if ($script:Piped) {
    $global:LASTEXITCODE = 1
    Write-Host '  La ventana queda abierta; revisa el error y vuelve a intentarlo.' -ForegroundColor Yellow
  } elseif ($env:CI -or $env:ORCH_NO_PAUSE) {
    exit 1
  } else {
    try { Read-Host 'Pulsa Enter para cerrar' | Out-Null } catch { }
    exit 1
  }
} finally {
  try { Stop-Transcript | Out-Null } catch { }
}
