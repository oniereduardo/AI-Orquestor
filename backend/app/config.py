"""Rutas y constantes del orquestador global."""
import os
from pathlib import Path

HOME = Path.home()
# Código del producto (este repositorio) y datos del usuario (config, base de datos, proyectos…) van por separado.
APP_ROOT = Path(__file__).resolve().parents[2]
ORCH_ROOT = Path(os.environ.get("ORCH_ROOT", HOME / ".ai-orchestrator")).resolve()


def app_version() -> str:
    """Versión instalada (archivo VERSION del repositorio)."""
    try:
        return (APP_ROOT / "VERSION").read_text(encoding="utf-8").strip() or "?"
    except OSError:
        return "?"

CORE_RULES_DIR = ORCH_ROOT / "core-rules"
SKILLS_DIR = ORCH_ROOT / "skills"
MCPS_DIR = ORCH_ROOT / "mcps"
ADAPTERS_DIR = MCPS_DIR / "adapters"
MCPS_REGISTRY = MCPS_DIR / "mcps.json"
PROJECTS_DIR = ORCH_ROOT / "projects"
DB_PATH = Path(os.environ.get("ORCH_DB", PROJECTS_DIR / "orchestrator.db"))

# Fuentes de skills del sistema (solo lectura) además de las globales.
SYSTEM_SKILL_DIRS = {
    "agents-home": HOME / ".agents" / "skills",
    "claude-home": HOME / ".claude" / "skills",
}
# Configuraciones MCP estándar de cada cliente (se leen, nunca se copian sus secretos).
MCP_CLIENT_CONFIGS = {
    "antigravity": HOME / ".gemini" / "config" / "mcp_config.json",
    "claude-code": HOME / ".claude.json",
    "opencode": HOME / ".config" / "opencode" / "opencode.json",
}

TASK_STATUSES = ("pending", "planning", "in_progress", "testing", "done")
TASK_PRIORITIES = ("low", "medium", "high", "critical")
NODE_TYPES = ("project", "use_case")
NODE_STATUSES = ("planned", "implemented", "tested")
EDGE_TYPES = ("belongs_to", "depends_on", "triggers", "cross_project_link")

CORS_ORIGINS = [
    "http://localhost:5173", "http://127.0.0.1:5173",
    "http://localhost:4173", "http://127.0.0.1:4173",
    "http://localhost:8000", "http://127.0.0.1:8000",
]
