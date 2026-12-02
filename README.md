<h1><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/spec2ship-logo-dark.svg"><img alt="Spec2Ship AI Assistant" src="docs/brand/spec2ship-logo-light.svg" width="295"></picture></h1>

> [Read in English](README.en.md) · [Guía de inicio (ES)](docs/getting-started.es.md) · [Getting Started (EN)](docs/getting-started.en.md) · [Changelog](CHANGELOG.md) · [Contribuir](CONTRIBUTING.md) · [Licencia (GPLv3)](LICENSE)

Orquestador local para trabajar con varios agentes de IA (Claude Code, Antigravity, OpenCode u otros) sobre tus proyectos:
tareas, relevos, mensajes, reglas, habilidades, conectores y un panel web. Sin login: solo escucha en `127.0.0.1`. Las
escrituras llevan `X-Orchestrator-Client` y el token Bearer de `config.json` (el panel y `orch` lo gestionan solos).

## Instalación
Requisitos: git, Python 3.11 o superior y Node.js 18 o superior.

```bash
# macOS y Linux
curl -fsSL https://raw.githubusercontent.com/oniereduardo/Spec2Ship-AI-Assistant/main/install.sh | bash
```
```powershell
# Windows (PowerShell) — en pruebas
irm https://raw.githubusercontent.com/oniereduardo/Spec2Ship-AI-Assistant/main/install.ps1 | iex
```

El instalador deja el programa en `~/.ai-orchestrator/app` y tus datos (configuración, base de datos, reglas, habilidades,
artefactos) en `~/.ai-orchestrator`. Añade `orch` al PATH, arranca el backend y abre el panel en http://127.0.0.1:8000,
donde un asistente te guía para registrar proyectos y agentes. Opciones: `ORCH_ROOT=<carpeta>`, `--branch <rama>`,
`--no-start`, `--no-path`.

## Uso diario
```bash
~/.ai-orchestrator/start.sh --api   # arranca el backend (sirve también el panel en :8000)
~/.ai-orchestrator/stop.sh
orch open [carpeta] [--view tasks]  # arranca si hace falta y abre el panel
orch status                          # tareas activas
orch version                         # versión instalada y la del backend
orch update                          # descarga la última versión, reinstala dependencias y reinicia
orch-test                            # pruebas automáticas (backend + frontend) sobre una copia temporal
```

Reglas para agentes: `ORCHESTRATOR.md` y `core-rules/00-orchestrator-protocol.md` en la carpeta de datos.

### Indicaciones para los agentes
Desde Ajustes › Sistema (o al añadir un agente) el orquestador puede añadir un bloque en el archivo global de
instrucciones de cada agente (`~/.claude/CLAUDE.md`, `~/.gemini/GEMINI.md` o `~/.config/opencode/AGENTS.md`) que le dice
dónde están las reglas y cómo informar. Se muestra antes una vista previa, se pide permiso, se guarda una copia
`.orch-bak` y el resto del archivo no se toca. Si el archivo ya tiene indicaciones escritas a mano, no se duplican.

### Arranque automático
Opcional y desactivado por defecto (Ajustes › Sistema o último paso del asistente). Crea un LaunchAgent en macOS
(`~/Library/LaunchAgents/com.ai-orchestrator.backend.plist`), un servicio de usuario de systemd en Linux o un acceso en la
carpeta Inicio en Windows. Surte efecto en el siguiente inicio de sesión.

## API
| Grupo | Endpoints |
| :--- | :--- |
| Proyectos | `GET/POST /api/projects` · `GET/PATCH/DELETE /api/projects/{id}` |
| Tareas | `GET/POST /api/tasks` · `GET /api/tasks/next-code?project_id=` · `GET/PATCH/DELETE /api/tasks/{id}` · `GET /api/tasks/by-code/{project}/{code}` · `POST /api/tasks/{id}/review` · `POST /api/tasks/{id}/subtasks` · `POST /api/tasks/{id}/plan` · `GET/POST /api/tasks/{id}/logs` · `POST /api/tasks/{id}/tests` |
| Actividad | `GET /api/logs` · `GET /api/stats` · `GET /api/events` (SSE) |
| Docs | `GET /api/docs` · `GET/PUT/DELETE /api/docs/file?path=` |
| Skills | `GET /api/skills` · `GET /api/skills/detail?id=` |
| MCPs | `GET/POST /api/mcps` · `GET/PATCH/PUT/DELETE /api/mcps/{id}` · `POST /api/mcps/{id}/run` (copia previa en `mcps.json.bak`; los scripts externos no cambian de comando desde el panel) |
| Mensajes | `POST /api/messages` · `GET /api/messages?agent=` · `GET /api/inbox?agent=` · `POST /api/inbox/read` · `GET/PATCH /api/agents` |
| Repositorio | `GET /api/repo/{proyecto}` (git local) · `POST /api/repo/{proyecto}/fetch` · `GET /api/repo/{proyecto}/gitlab` · `GET /api/repo/{proyecto}/github` · `GET /api/repo/{proyecto}/hosting` (elige GitLab o GitHub según el remoto) |
| Búsqueda | `GET /api/search?q=&project_id=` (tareas, planes, mensajes, guías, habilidades y artefactos; sin tildes ni mayúsculas) |
| Basecamp | `GET /api/basecamp/status` · `PATCH /api/basecamp/config` · `POST /api/basecamp/draft` · `POST /api/basecamp/run` (publicar exige `confirm: true`) |
| Acciones | `GET /api/actions` · `GET /api/actions/workflow-status` · `POST /api/actions/{claim,handoff,project-map,monthly-report,notify,selftest}` |
| Ajustes | `GET/PATCH /api/settings` · `POST /api/settings/token` |
| Onboarding | `POST /api/onboarding/scan` · `POST /api/onboarding/register` · `GET /api/onboarding/rule-packs` · `POST /api/onboarding/rule-packs/apply` (paquetes neutro, Flutter, web y Python; nunca sobrescribe) |
| Agentes | `GET/POST /api/agents/config` · `PUT/DELETE /api/agents/config/{nombre}` · `GET/POST /api/agents/config/{nombre}/hook` (vista previa · instalar o retirar la entrega automática, con copia `.orch-bak`) · `GET/POST /api/agents/config/{nombre}/instructions` (indicaciones del orquestador en el archivo global del agente) |
| Contrato OpenAPI | `POST /api/openapi` · `GET/PUT /api/openapi/{id}` · `POST /api/openapi/{id}/preview` · `POST /api/openapi/{id}/apply` (crea tareas; credenciales en el llavero) |
| Plantillas de módulo | `GET /api/templates` · `GET /api/templates/{id}/targets?project_id=` · `POST /api/templates/{id}/preview` · `POST /api/templates/{id}/generate` (nunca sobrescribe; plantillas en `~/.ai-orchestrator/templates`) |
| Acciones propias y de repo | `GET/POST /api/custom-actions` (`?project_id=&source=all\|local\|repo`) · `GET /api/custom-actions/presets?project_id=` · `POST /api/custom-actions/import` · `PUT/DELETE /api/custom-actions/{id}` · `POST /api/custom-actions/{id}/export-to-repo` · `POST /api/custom-actions/{id}/run` (ejecutable sin shell, parámetros `{param:nombre}`, `subdir`, `env`/`secret:`, acciones versionadas en `.spec2ship/actions.json` sin acceso a `secret:` y con huella de lo revisado; las externas y las de repositorio solo se confirman desde un navegador emparejado —`orch action run` no puede—; CLI `orch action list\|run`) |
| Emparejar el panel | `GET /api/panel/session` · `POST /api/panel/pair/start` (código de 6 dígitos en un diálogo del sistema o en la terminal) · `POST /api/panel/pair/complete` (cookie HttpOnly de 30 días) · `DELETE /api/panel/session` · `POST /api/panel/sessions/revoke` |
| Integraciones | `GET /api/integrations` · `POST /api/integrations` (otra conexión de GitLab/GitHub) · `PUT/DELETE /api/integrations/{id}` · `POST /api/integrations/{id}/test` (Jira: próximamente; claves en el llavero). Conexión de cada proyecto: `PATCH /api/projects/{id}` con `repo_connection` (`''` = automática) |
| Sistema | `GET /api/system` (versión, avisos, credenciales, PDF, git, Node, entrega automática e indicaciones de cada agente) · `GET/POST /api/system/autostart` (arranque al iniciar sesión; exige `confirm: true`) |
| Ejemplos | `POST/DELETE /api/actions/seed-examples` |
| Artefactos | `GET/POST /api/artifacts` · `GET/PUT/DELETE /api/artifacts/{proyecto}/{nombre}` · `POST …/export` (pdf · docx · md → ~/Downloads) |
| Grafo | `GET /api/graph?project_id=` · `POST /api/graph/sync` · `POST /api/graph/nodes` · `PATCH/DELETE /api/graph/nodes/{id}` · `POST /api/graph/edges` · `DELETE /api/graph/edges/{id}` |

## Contenido inicial
Al arrancar por primera vez, el backend crea en la carpeta de datos lo que falte a partir de `defaults/`: el protocolo y las
notas de cada herramienta (`core-rules/`), 11 habilidades (`skills/`), `ORCHESTRATOR.md` y un registro MCP vacío. Nunca
sobrescribe nada que ya exista. Las habilidades de terceros incluidas se distribuyen con licencia MIT: ver
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Mensajes a los agentes
Los tres agentes reciben automáticamente los mensajes del panel en proyectos registrados (máx. 2 s, en silencio si no hay nada):
- **Claude Code:** hooks `SessionStart` y `UserPromptSubmit` en `~/.claude/settings.json` (`orch inbox --hook`).
- **Antigravity:** hooks `SessionStart` y `PreInvocation` en `~/.gemini/config/hooks.json` (`orch inbox --hook=antigravity`).
- **OpenCode:** plugin `~/.config/opencode/plugins/orch-inbox.js` con el hook `experimental.chat.system.transform` (`orch inbox --hook=plain`).

## Pruebas
`bin/orch-test` (o Acciones › selftest) ejecuta `backend/tests` con pytest sobre un `ORCH_ROOT` temporal con dos repos git
de juguete —nunca toca la base de datos, `config.json`, el registro MCP ni los artefactos reales— y `frontend/tests` con
`node --test`. Dependencias de desarrollo: `backend/requirements-dev.txt`.

## Secretos
Los tokens de integraciones se guardan en el almacén del sistema (llavero de macOS, Secret Service en Linux,
Administrador de credenciales en Windows) mediante `keyring`. Si no hay almacén, o con `ORCH_SECRETS=file`, van a
`config.json` (600). Al arrancar se migran los que hubiera en `config.json`.

## Red de casos de uso: analizadores
Cada proyecto tiene un analizador (`projects.analyzer`): `auto` (el de mayor prioridad que encaje con sus archivos),
`manual` (sin análisis) o el id de uno concreto. Incluidos: Flutter, JS/TS, Python (en código) y 17 presets declarativos en
`backend/app/analyzers/*.json`: **Spring Boot** (Java/Kotlin: paquetes bajo `@SpringBootApplication`, etiquetas controller,
service, repository, entity, config, security… y número de endpoints), Android, Laravel, Rails, Django, .NET, Go, Rust,
Elixir, Scala, Java/Kotlin genérico, Swift, PHP, Ruby, monorepos JS, Dart y C/C++.

Para añadir un lenguaje sin programar, crea `~/.ai-orchestrator/analyzers/<id>.json` (o usa Ajustes › Analizadores, que
permite probarlo contra un proyecto antes de guardar). Un archivo con el mismo id que un preset lo sustituye. Formato
documentado en `backend/app/services/analyzers.py`. API: `GET/POST /api/analyzers` · `GET/PUT/DELETE /api/analyzers/{id}` ·
`POST /api/analyzers/test`.

## Licencia
Distribuido bajo licencia **GNU General Public License v3.0 (GPLv3)**. Consulta [LICENSE](LICENSE) y los avisos de terceros en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
