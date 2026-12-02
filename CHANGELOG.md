# Changelog

Todos los cambios relevantes de **Spec2Ship AI Orquestor** se documentan en este archivo.
El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el versionado usa [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-01

### Añadido
- **Licencia GNU GPLv3** (`LICENSE`) y avisos de terceros (`THIRD_PARTY_NOTICES.md`).
- **Separación de código y datos:** el código vive en `~/.ai-orchestrator/app` (repositorio git) y los datos del usuario (`config.json`, SQLite, proyectos, artefactos, reglas, habilidades, MCPs y copias de seguridad) viven en `ORCH_ROOT` (`~/.ai-orchestrator` por defecto).
- **Contenido inicial neutro (`defaults/`):** protocolo de orquestación, notas de rol, 11 habilidades genéricas con licencias documentadas en `THIRD_PARTY_NOTICES.md` y registro MCP vacío por defecto.
- **Instalador de un comando:** `install.sh` (macOS y Linux) e `install.ps1` (Windows PowerShell), con puerto configurable (`ORCH_PORT`) y actualización mediante `orch update` / `orch-update`.
- **Asistente de primer uso (6 pasos):** selección de idioma, escaneo y registro de proyectos (incluyendo Spring Boot, Java, Flutter, JS/TS, Python, Go, Rust, .NET, Laravel, Ruby), configuración de agentes, integraciones, paquetes de reglas y arranque automático opcional.
- **Agentes y entrega automática:**
  - Entrega automática del buzón con vista previa diff y copia `.orch-bak` para Claude Code, Antigravity y OpenCode (macOS, Linux y Windows).
  - Instalación opcional de indicaciones globales del orquestador (`CLAUDE.md`, `GEMINI.md`, `AGENTS.md`) sin tocar instrucciones previas.
- **Panel web Mission Control (ES/EN):**
  - Internacionalización completa en español e inglés en todas las vistas, modales y mensajes de error de la API (`X-Orchestrator-Lang`), con selector `ES | EN` en cabecera.
  - Carga diferida por vista (`React.lazy`) manteniendo el bundle principal por debajo de 250 KB.
  - Dashboard con históricos semanales, Tablero de tareas con aprobación de planes, Agentes con chat en vivo, Repositorio (git + GitLab/GitHub), Guías y reglas, Artefactos con exportación a PDF/DOCX/MD y publicación en Basecamp, Habilidades, MCPs y conectores, Red de casos de uso, Acciones propias y Ajustes (General, Agentes, Integraciones, Reporte y Basecamp, Sistema, Papelera, Copias de seguridad).
- **20 analizadores para la Red de casos de uso:** Flutter, JS/TS, Python y 17 presets declarativos JSON (Spring Boot, Android, Laravel, Rails, Django, .NET, Go, Rust, Elixir, Scala, Java/Kotlin, Swift, PHP, Ruby, monorepos JS, Dart y C/C++) más editor de analizadores propios.
- **Soporte multiplataforma y CI:** scripts `start/stop/update` para macOS, Linux y Windows, arranque automático opcional (LaunchAgent, systemd usuario, carpeta Inicio), llavero del sistema vía `keyring`, notificaciones nativas, detección de Chrome/Chromium/Edge y flujo CI en GitHub Actions para Ubuntu, macOS y Windows.
- **Pruebas automáticas (`bin/orch-test`):** pruebas de backend (`pytest`) y frontend (`node --test`), incluyendo cobertura de traducción al inglés (`i18n-en.test.mjs`), errores del backend en inglés (`test_errors_i18n.py`), compatibilidad multiplataforma (`test_cross_platform.py`) y recorrido completo de usuario nuevo (`test_fresh_user_flow.py`).
