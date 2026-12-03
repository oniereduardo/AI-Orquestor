import json
import re
import shutil

from pathlib import Path
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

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


_IMAGE_EXTS = {".svg", ".png", ".webp", ".jpg", ".jpeg", ".ico"}
_IMAGE_FOLDERS = (
    "assets/images",
    "assets/icons",
    "assets/icon",
    "assets",
    "images",
    "img",
    "icons",
    "public/images",
    "public/icons",
    "public",
    "frontend/public",
    "src/assets",
    "static/images",
    "static",
    "web/icons",
    "web",
    "resources/images",
)


class ProjectIconIn(BaseModel):
    rel_path: str


def _custom_icon(project_id: str) -> Path | None:
    if not project_id:
        return None
    for ext in ("svg", "png", "webp", "jpg", "jpeg", "ico"):
        custom = PROJECTS_DIR / project_id / f"icon.{ext}"
        if custom.is_file():
            return custom
    return None


def find_project_icon(project_id: str, repo_path: str = "") -> Path | None:
    """Localiza el isotipo/icono representativo de un proyecto (personalizado o detectado en su repo)."""
    custom = _custom_icon(project_id)
    if custom:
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


def _icon_meta(project_id: str, repo_path: str = "") -> tuple[bool, int | None, bool]:
    custom = _custom_icon(project_id)
    icon = custom or find_project_icon(project_id, repo_path)
    if not icon:
        return False, None, False
    try:
        ver = icon.stat().st_mtime_ns
    except OSError:
        ver = None
    return True, ver, custom is not None


def _safe_repo_image(repo_path: str, rel_path: str) -> Path:
    if not repo_path or not rel_path:
        raise HTTPException(400, "Imagen no válida")
    root = Path(repo_path).resolve()
    target = (root / rel_path).resolve()
    if not target.is_relative_to(root) or not target.is_file() or target.suffix.lower() not in _IMAGE_EXTS:
        raise HTTPException(404, "Imagen no encontrada en el proyecto")
    return target


def _list_repo_images(repo_path: str, limit: int = 80) -> list[dict]:
    """Lista las imágenes disponibles en las carpetas de imágenes/assets del proyecto."""
    if not repo_path:
        return []
    root = Path(repo_path).resolve()
    if not root.is_dir():
        return []
    seen: set[str] = set()
    items: list[dict] = []

    def add_file(f: Path, priority: int) -> None:
        if len(items) >= limit or f.suffix.lower() not in _IMAGE_EXTS or not f.is_file():
            return
        try:
            st = f.stat()
        except OSError:
            return
        if st.st_size <= 0 or st.st_size > 5 * 1024 * 1024:
            return
        try:
            rel = f.resolve().relative_to(root).as_posix()
        except ValueError:
            return
        if rel in seen:
            return
        seen.add(rel)
        folder = Path(rel).parent.as_posix()
        items.append({
            "rel_path": rel,
            "name": f.name,
            "folder": "" if folder == "." else folder,
            "ext": f.suffix.lower().lstrip("."),
            "size": st.st_size,
            "_prio": priority,
        })

    # 1. Priorizar carpetas típicas de imágenes/assets del proyecto
    for rel_dir in _IMAGE_FOLDERS:
        d = root / rel_dir
        if not d.is_dir():
            continue
        queue: list[tuple[Path, int]] = [(d, 0)]
        visited = 0
        while queue and visited < 120 and len(items) < limit:
            cur, depth = queue.pop(0)
            visited += 1
            try:
                entries = sorted(cur.iterdir(), key=lambda p: p.name.lower())
            except OSError:
                continue
            for entry in entries:
                if entry.is_dir():
                    if depth < 3 and not entry.name.startswith(".") and entry.name not in _ICON_SKIP_DIRS:
                        queue.append((entry, depth + 1))
                else:
                    add_file(entry, 0)

    # 2. Respaldo: escaneo superficial acotado del repositorio si aún hay espacio
    if len(items) < limit:
        queue = [(root, 0)]
        visited = 0
        while queue and visited < 300 and len(items) < limit:
            cur, depth = queue.pop(0)
            visited += 1
            try:
                entries = sorted(cur.iterdir(), key=lambda p: p.name.lower())
            except OSError:
                continue
            for entry in entries:
                if entry.is_dir():
                    if depth < 4 and not entry.name.startswith(".") and entry.name not in _ICON_SKIP_DIRS:
                        queue.append((entry, depth + 1))
                else:
                    add_file(entry, 1)

    items.sort(key=lambda x: (x["_prio"], _ICON_EXT_RANK.get("." + x["ext"], 9), x["folder"], x["name"].lower()))
    for x in items:
        x.pop("_prio", None)
    return items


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
            has_icon, icon_ver, is_custom = _icon_meta(p["id"], p["path"])
            p["has_icon"] = has_icon
            p["icon_version"] = icon_ver
            p["custom_icon"] = is_custom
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


@router.get("/{project_id}/images")
def list_project_images(project_id: str):
    with get_conn() as conn:
        p = get_project_or_404(conn, project_id)
    has_icon, icon_ver, is_custom = _icon_meta(project_id, p["path"])
    return {
        "images": _list_repo_images(p["path"]),
        "has_icon": has_icon,
        "icon_version": icon_ver,
        "custom_icon": is_custom,
    }


@router.get("/{project_id}/image")
def get_project_image(project_id: str, rel: str):
    with get_conn() as conn:
        p = get_project_or_404(conn, project_id)
    return FileResponse(_safe_repo_image(p["path"], rel))


@router.put("/{project_id}/icon")
def set_project_icon(project_id: str, body: ProjectIconIn):
    with get_conn() as conn:
        p = get_project_or_404(conn, project_id)
    src = _safe_repo_image(p["path"], body.rel_path)
    dest_dir = PROJECTS_DIR / project_id
    dest_dir.mkdir(parents=True, exist_ok=True)
    for ext in ("svg", "png", "webp", "jpg", "jpeg", "ico"):
        old = dest_dir / f"icon.{ext}"
        if old.is_file():
            old.unlink()
    dest = dest_dir / f"icon{src.suffix.lower()}"
    shutil.copy2(src, dest)
    has_icon, icon_ver, is_custom = _icon_meta(project_id, p["path"])
    publish("project.updated", {"id": project_id, "has_icon": has_icon, "icon_version": icon_ver, "custom_icon": is_custom})
    return {"ok": True, "has_icon": has_icon, "icon_version": icon_ver, "custom_icon": is_custom}


@router.delete("/{project_id}/icon")
def reset_project_icon(project_id: str):
    with get_conn() as conn:
        p = get_project_or_404(conn, project_id)
    dest_dir = PROJECTS_DIR / project_id
    for ext in ("svg", "png", "webp", "jpg", "jpeg", "ico"):
        old = dest_dir / f"icon.{ext}"
        if old.is_file():
            old.unlink()
    has_icon, icon_ver, is_custom = _icon_meta(project_id, p["path"])
    publish("project.updated", {"id": project_id, "has_icon": has_icon, "icon_version": icon_ver, "custom_icon": is_custom})
    return {"ok": True, "has_icon": has_icon, "icon_version": icon_ver, "custom_icon": is_custom}


@router.get("/{project_id}")
def get_project(project_id: str):
    with get_conn() as conn:
        p = get_project_or_404(conn, project_id)
        p["task_counts"] = {r["status"]: r["n"] for r in conn.execute(
            "SELECT status, COUNT(*) n FROM tasks WHERE project_id=? AND parent_id IS NULL AND deleted_at IS NULL GROUP BY status",
            (project_id,))}
        p["context_dir"] = str(PROJECTS_DIR / project_id)
        p["detected_analyzer"] = _detect(p["path"])
        has_icon, icon_ver, is_custom = _icon_meta(p["id"], p["path"])
        p["has_icon"] = has_icon
        p["icon_version"] = icon_ver
        p["custom_icon"] = is_custom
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
