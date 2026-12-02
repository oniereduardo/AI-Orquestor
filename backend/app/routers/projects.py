import json
import re
import shutil

from fastapi import APIRouter, HTTPException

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


@router.get("/{project_id}")
def get_project(project_id: str):
    with get_conn() as conn:
        p = get_project_or_404(conn, project_id)
        p["task_counts"] = {r["status"]: r["n"] for r in conn.execute(
            "SELECT status, COUNT(*) n FROM tasks WHERE project_id=? AND parent_id IS NULL AND deleted_at IS NULL GROUP BY status",
            (project_id,))}
        p["context_dir"] = str(PROJECTS_DIR / project_id)
        p["detected_analyzer"] = _detect(p["path"])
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
