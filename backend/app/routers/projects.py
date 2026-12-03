import json
import re
import shutil

from pathlib import Path
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from ..config import PROJECTS_DIR
from ..db import get_conn, now, row, rows
from ..events import publish
from ..schemas import ProjectIn, ProjectPatch

router = APIRouter(prefix="/api/projects", tags=["projects"])


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "project"


def _write_meta(p: dict) -> None:
    d = PROJECTS_DIR / p["id"]
    d.mkdir(parents=True, exist_ok=True)
    meta = {k: p[k] for k in ("id", "name", "path", "description", "stack", "color")}
    (d / "project.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")


def _check_connection(conn_id: str | None) -> None:
    from ..services import git_connections
    if conn_id and git_connections.get(conn_id) is None:
        raise HTTPException(400, f"No existe la conexión «{conn_id}»: créala en Ajustes › Integraciones")


def get_project_or_404(conn, project_id: str) -> dict:
    p = row(conn.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone())
    if not p:
        raise HTTPException(404, f"Proyecto '{project_id}' no existe")
    return p


def _detect(path: str) -> str:
    """Tecnología detectada para el analizador «auto» (flutter, js, python o manual)."""
    from pathlib import Path as _P
    from ..services.graph_sync import detect
    return detect(_P(path)) if _P(path).is_dir() else "manual"


_ICON_CANDIDATES = (
    "frontend/public/favicon.svg",
    "frontend/public/logo.svg",
    "frontend/public/logo.png",
    "frontend/public/icon.svg",
    "frontend/public/icon.png",
    "public/favicon.svg",
    "public/logo.svg",
    "public/logo.png",
    "public/icon.svg",
    "public/icon.png",
    "public/favicon.png",
    "src/assets/logo.svg",
    "src/assets/logo.png",
    "app/icon.svg",
    "app/icon.png",
    "static/favicon.svg",
    "static/logo.svg",
    "static/logo.png",
    "logo.svg",
    "logo.png",
    "icon.svg",
    "icon.png",
    "favicon.svg",
    "assets/icon/icon.png",
    "assets/icons/icon.png",
    "assets/images/logo.png",
    "assets/images/app_icon.png",
    "assets/logo.png",
    "assets/icon.png",
    "web/icons/Icon-192.png",
    "web/favicon.png",
    "android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png",
    "android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png",
    "android/app/src/main/res/mipmap-xhdpi/ic_launcher.png",
    "ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-60x60@3x.png",
)

_ICON_SKIP_DIRS = {
    ".git", "node_modules", "build", "dist", ".venv", "venv", "target", "Pods",
    ".dart_tool", ".next", ".nuxt", "vendor", "__pycache__", ".idea", ".vscode",
    "coverage", "out", ".gradle", ".cache", "DerivedData", "tmp", "temp",
    "test", "tests", "__tests__",
}
_ICON_NAME_RE = re.compile(
    r"^(app[-_]?icon|ic[-_]?launcher|logo|icon|brand|favicon|isotipo|isotype)([._-].*)?\.(svg|png|webp|ico)$",
    re.IGNORECASE,
)
_ICON_EXT_RANK = {".svg": 0, ".png": 1, ".webp": 2, ".ico": 3}


def _scan_repo_icon(root: Path, max_depth: int = 4, max_dirs: int = 400) -> Path | None:
    """Búsqueda superficial y acotada de un icono/logo representativo en cualquier tipo de repo."""
    queue: list[tuple[Path, int]] = [(root, 0)]
    visited = 0
    best: tuple[tuple[int, int, int, int, str], Path] | None = None
    while queue and visited < max_dirs:
        cur, depth = queue.pop(0)
        visited += 1
        try:
            entries = sorted(cur.iterdir(), key=lambda p: p.name.lower())
        except OSError:
            continue
        for entry in entries:
            name = entry.name
            if entry.is_dir():
                if depth < max_depth and not name.startswith(".") and name not in _ICON_SKIP_DIRS:
                    queue.append((entry, depth + 1))
                continue
            m = _ICON_NAME_RE.match(name)
            if not m or not entry.is_file():
                continue
            ext_rank = _ICON_EXT_RANK.get(entry.suffix.lower(), 9)
            exact_rank = 0 if not m.group(2) else 1
            score = (ext_rank, exact_rank, depth, len(name), str(entry))
            if best is None or score < best[0]:
                best = (score, entry)
    return best[1] if best else None


def find_project_icon(project_id: str, repo_path: str = "") -> Path | None:
    """Localiza el isotipo/icono representativo de un proyecto (personalizado o detectado en su repo)."""
    if project_id:
        for ext in ("svg", "png", "webp", "jpg", "jpeg"):
            custom = PROJECTS_DIR / project_id / f"icon.{ext}"
            if custom.is_file():
                return custom
    if repo_path:
        root = Path(repo_path)
        if root.is_dir():
            for rel in _ICON_CANDIDATES:
                cand = root / rel
                if cand.is_file():
                    return cand
            return _scan_repo_icon(root)
    return None


@router.get("")
def list_projects():
    with get_conn() as conn:
        projects = rows(conn.execute("SELECT * FROM projects ORDER BY name"))
        counts = conn.execute(
            "SELECT project_id, status, COUNT(*) n FROM tasks WHERE parent_id IS NULL AND deleted_at IS NULL GROUP BY project_id, status")
        by = {}
        for r in counts:
            by.setdefault(r["project_id"], {})[r["status"]] = r["n"]
        for p in projects:
            p["task_counts"] = by.get(p["id"], {})
            p["context_dir"] = str(PROJECTS_DIR / p["id"])
            p["detected_analyzer"] = _detect(p["path"])
            p["has_icon"] = find_project_icon(p["id"], p["path"]) is not None
        return projects


@router.post("", status_code=201)
def create_project(body: ProjectIn):
    _check_connection(body.repo_connection)
    pid = body.id or slugify(body.name)
    ts = now()
    with get_conn() as conn:
        if conn.execute("SELECT 1 FROM projects WHERE id=? OR path=?", (pid, body.path)).fetchone():
            raise HTTPException(409, "Ya existe un proyecto con ese id o ruta")
        conn.execute(
            "INSERT INTO projects(id,name,path,description,stack,color,analyzer,repo_connection,created_at,updated_at) "
            "VALUES(?,?,?,?,?,?,?,?,?,?)",
            (pid, body.name, body.path, body.description, body.stack, body.color, body.analyzer, body.repo_connection, ts, ts))
        p = get_project_or_404(conn, pid)
    _write_meta(p)
    publish("project.created", p)
    return p


@router.get("/{project_id}/icon")
def get_project_icon(project_id: str):
    with get_conn() as conn:
        p = get_project_or_404(conn, project_id)
    icon = find_project_icon(project_id, p["path"])
    if not icon:
        raise HTTPException(404, f"Proyecto '{project_id}' no tiene icono")
    return FileResponse(icon)


@router.get("/{project_id}")
def get_project(project_id: str):
    with get_conn() as conn:
        p = get_project_or_404(conn, project_id)
        p["task_counts"] = {r["status"]: r["n"] for r in conn.execute(
            "SELECT status, COUNT(*) n FROM tasks WHERE project_id=? AND parent_id IS NULL AND deleted_at IS NULL GROUP BY status",
            (project_id,))}
        p["context_dir"] = str(PROJECTS_DIR / project_id)
        p["detected_analyzer"] = _detect(p["path"])
        p["has_icon"] = find_project_icon(p["id"], p["path"]) is not None
        return p


@router.patch("/{project_id}")
def update_project(project_id: str, body: ProjectPatch):
    changes = body.model_dump(exclude_none=True)
    _check_connection(changes.get("repo_connection"))
    with get_conn() as conn:
        get_project_or_404(conn, project_id)
        if changes:
            sets = ", ".join(f"{k}=?" for k in changes)
            conn.execute(f"UPDATE projects SET {sets}, updated_at=? WHERE id=?",
                         (*changes.values(), now(), project_id))
        p = get_project_or_404(conn, project_id)
    _write_meta(p)
    publish("project.updated", p)
    return p


@router.delete("/{project_id}")
def delete_project(project_id: str, purge_files: bool = False):
    with get_conn() as conn:
        get_project_or_404(conn, project_id)
        conn.execute("DELETE FROM projects WHERE id=?", (project_id,))
    if purge_files:
        shutil.rmtree(PROJECTS_DIR / project_id, ignore_errors=True)
    publish("project.deleted", {"id": project_id})
    return {"deleted": project_id, "files_purged": purge_files}
