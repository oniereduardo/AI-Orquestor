"""Contenido inicial de una instalación nueva (carpeta defaults/ del repositorio).

Solo se copia lo que falta en la carpeta de datos: nunca se sobrescribe nada del usuario.
- core-rules/ y skills/ se crean enteras si no existen (si existen, son del usuario y no se tocan).
- ORCHESTRATOR.md y mcps/mcps.json, si faltan.
"""
import shutil

from ..config import APP_ROOT, ORCH_ROOT

DEFAULTS_DIR = APP_ROOT / "defaults"


def seed() -> list[str]:
    created = []
    if not DEFAULTS_DIR.is_dir():
        return created
    for name in ("core-rules", "skills"):
        src, dst = DEFAULTS_DIR / name, ORCH_ROOT / name
        if src.is_dir() and not dst.exists():
            shutil.copytree(src, dst)
            created.append(f"{name}/")
    for rel in ("ORCHESTRATOR.md", "mcps/mcps.json"):
        src, dst = DEFAULTS_DIR / rel, ORCH_ROOT / rel
        if src.is_file() and not dst.exists():
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            created.append(rel)
    return created
