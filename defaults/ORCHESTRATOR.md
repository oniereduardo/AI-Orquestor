# 🛰️ Spec2Ship AI Orquestor — Regla maestra

Punto de entrada único para los agentes de IA (Claude Code, Antigravity, OpenCode u otros) en cualquier proyecto registrado.

## Qué leer y en qué orden
1. `core-rules/00-orchestrator-protocol.md` — cómo coordinarse y reportar (obligatorio).
2. `core-rules/<tu-herramienta>.md` — notas de tu herramienta (`claude-code.md`, `antigravity.md`, `opencode.md`), si existe.
3. `projects/<id>/rules/*.md` — reglas propias del proyecto (si existen).
4. `projects/<id>/context/PROJECT_MAP.md` — mapa del código (Map-First).
5. Habilidades: `skills/` y `projects/<id>/skills/` (inventario: `GET /api/skills`).

## Dónde vive cada cosa (carpeta de datos, por defecto `~/.ai-orchestrator`)
| Carpeta | Contenido |
| :--- | :--- |
| `core-rules/` | Reglas globales y el protocolo del orquestador. |
| `skills/` | Habilidades compartidas por todos los proyectos. |
| `mcps/mcps.json` | Registro de MCPs y conectores (sin secretos). |
| `projects/orchestrator.db` | Proyectos, tareas, mensajes, tests y red de casos de uso (SQLite). |
| `projects/<id>/` | `context/` (mapa del código), `rules/`, `skills/` y `artifacts/` del proyecto. |
| `artifacts/` | Artefactos generales (sin proyecto). |
| `app/` | El programa (repositorio de Spec2Ship AI Orquestor). |

## Arranque
```bash
~/.ai-orchestrator/start.sh        # backend + panel
~/.ai-orchestrator/start.sh --api  # solo backend (sirve también el panel compilado en :8000)
~/.ai-orchestrator/stop.sh
~/.ai-orchestrator/bin/orch-open [carpeta] [--view tasks]  # arranca si hace falta y abre el panel del proyecto
```
