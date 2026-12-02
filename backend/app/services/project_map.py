"""Port de update_project_map.py: genera el mapa de lib/ sin escribir en el repo por defecto."""
import os
from pathlib import Path

IGNORE_DIRS = {".git", ".dart_tool", "build", ".idea", "ios", "android", "web", "windows", "macos", "linux",
               "test", "generated"}


def generate_tree(project_root: Path, orch_hint: str) -> str:
    lib_path = project_root / "lib"
    if not lib_path.exists():
        return "No lib/ directory found."
    lines = ["# 🗺️ Project Global Map & Context\n", "## 📂 Architecture Structure (Clean Architecture)\n"]
    for root, dirs, files in os.walk(lib_path):
        dirs[:] = sorted(d for d in dirs if d not in IGNORE_DIRS)
        rel = Path(root).relative_to(lib_path)
        level = 0 if str(rel) == "." else len(rel.parts)
        indent, subindent = "  " * level, "  " * (level + 1)
        lines.append("- `/lib`" if level == 0 else f"{indent}- `{Path(root).name}/`")
        for f in sorted(files):
            if f.endswith(".dart") and not f.endswith((".g.dart", ".freezed.dart")):
                lines.append(f"{subindent}- `{f}`")
    lines += [
        "\n## ⚡ Core Rules for Agents",
        "1. No escanear todo el proyecto. Consultar este mapa primero.",
        "2. Leer únicamente los archivos del feature específico afectado por la tarea.",
        f"3. Si agregas, eliminas o mueves archivos/módulos, regenera el mapa: {orch_hint}",
    ]
    return "\n".join(lines) + "\n"
