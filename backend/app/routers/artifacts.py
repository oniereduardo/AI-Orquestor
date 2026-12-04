"""Artefactos generados por los agentes (informes, planes, specs…) guardados como Markdown por proyecto.

- Proyecto registrado → ~/.ai-orchestrator/projects/<id>/artifacts/<slug>.md
- Sin proyecto («general») → ~/.ai-orchestrator/artifacts/<slug>.md
Metadatos en frontmatter YAML: title, project, type, tags, author, created, updated.
"""
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal, Optional

import yaml
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..config import HOME, ORCH_ROOT, PROJECTS_DIR
from ..db import get_conn, rows
from ..events import publish
from ..services import export

router = APIRouter(prefix="/api/artifacts", tags=["artifacts"])
GENERAL = "general"
GENERAL_DIR = ORCH_ROOT / "artifacts"
DOWNLOADS = HOME / "Downloads"
FRONT = re.compile(r"^---\s*\n(.*?)\n---\s*\n?", re.S)
NAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,120}\.md$")


class ArtifactIn(BaseModel):
    project_id: str = GENERAL
    title: str = Field(..., min_length=1, max_length=200)
    content: str
    type: str = "documento"
    tags: list[str] = []
    author: str = ""
    name: Optional[str] = Field(None, description="nombre de archivo; si falta se deriva del título")
    overwrite: bool = False
    task_id: Optional[int] = Field(None, description="tarea a la que se relaciona el artefacto")


class ArtifactUpdate(BaseModel):
    content: Optional[str] = None
    title: Optional[str] = None
    type: Optional[str] = None
    tags: Optional[list[str]] = None


class ExportIn(BaseModel):
    format: Literal["pdf", "docx", "md"]
    reveal: bool = False


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _slug(text: str) -> str:
    s = text.lower()
    for a, b in zip("áéíóúüñ", "aeiouun"):
        s = s.replace(a, b)
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:80] or "artefacto"


def _projects() -> dict[str, dict]:
    with get_conn() as conn:
        return {p["id"]: p for p in rows(conn.execute("SELECT * FROM projects"))}


def _dir(project_id: str, create: bool = False) -> Path:
    if project_id == GENERAL:
        d = GENERAL_DIR
    else:
        if project_id not in _projects():
            raise HTTPException(404, f"Proyecto '{project_id}' no existe")
        d = PROJECTS_DIR / project_id / "artifacts"
    if create:
        d.mkdir(parents=True, exist_ok=True)
    return d


def _file(project_id: str, name: str) -> Path:
    if not NAME_RE.match(name):
        raise HTTPException(400, "Nombre de artefacto no válido")
    f = _dir(project_id) / name
    if not f.is_file():
        raise HTTPException(404, f"No existe el artefacto {project_id}/{name}")
    return f


def _split(text: str) -> tuple[dict, str]:
    m = FRONT.match(text)
    if not m:
        return {}, text
    try:
        meta = yaml.safe_load(m.group(1)) or {}
    except yaml.YAMLError:
        meta = {}
    return (meta if isinstance(meta, dict) else {}), text[m.end():]


def _compose(meta: dict, body: str) -> str:
    return "---\n" + yaml.safe_dump(meta, allow_unicode=True, sort_keys=False).strip() + "\n---\n\n" + body.lstrip("\n")


def _title_from(body: str, fallback: str) -> str:
    m = re.search(r"^#\s+(.+)$", body, re.M)
    return m.group(1).strip() if m else fallback


def _meta(project_id: str, f: Path, with_content: bool = False) -> dict:
    text = f.read_text(encoding="utf-8")
    meta, body = _split(text)
    st = f.stat()
    out = {
        "project_id": project_id, "name": f.name, "path": str(f),
        "title": str(meta.get("title") or _title_from(body, f.stem)),
        "type": str(meta.get("type") or "documento"), "tags": meta.get("tags") or [],
        "author": str(meta.get("author") or ""),
        "created": str(meta.get("created") or datetime.fromtimestamp(st.st_ctime, timezone.utc).isoformat(timespec="seconds")),
        "updated": datetime.fromtimestamp(st.st_mtime, timezone.utc).isoformat(timespec="seconds"),
        "size": st.st_size, "words": len(re.findall(r"\w+", body)),
        "task": str(meta.get("task") or ""), "task_id": meta.get("task_id"),
    }
    if with_content:
        out["content"] = body
        out["raw"] = text
    return out


def upsert(project_id: str, name: str, title: str, type: str, body: str, **extra) -> dict:
    """Crea o reemplaza un artefacto generado automáticamente (plan, QA, mapa, mensual…)."""
    d = _dir(project_id, create=True)
    f = d / name
    created = _now()
    if f.exists():
        created = _split(f.read_text(encoding="utf-8"))[0].get("created") or created
    meta = {"title": title, "project": project_id, "type": type, "tags": extra.pop("tags", []),
            "author": extra.pop("author", "Spec2Ship AI Assistant"), **extra, "created": created, "updated": _now()}
    f.write_text(_compose(meta, body), encoding="utf-8")
    m = _meta(project_id, f)
    publish("artifact.updated" if created != meta["updated"] else "artifact.created", m)
    return m


def slug(text: str) -> str:
    return _slug(text)


EXAMPLES = [
    ("plan", "Plan técnico · Ejemplo de caso de uso",
     "# Plan técnico · Ejemplo de caso de uso\n\n## Objetivo\n\nMostrar cómo se ve un plan generado por el agente.\n\n## Plan\n\n1. Modelo y reglas del caso de uso\n2. Acceso a datos\n3. Interfaz o endpoint\n4. Tests unitarios y de integración\n\n## Subtareas\n\n- [x] Lógica y datos — **Claude Code**\n- [ ] UI y QA — **Antigravity**\n"),
    ("qa", "Reporte QA · Ejemplo de ejecución",
     "# Reporte QA · Ejemplo de ejecución\n\n## Resultado\n\n> [!TIP]\n> Pasó: 12 en verde, 0 fallidos, 0 omitidos\n\n## Ejecuciones\n\n| Suite | Comando | Resultado |\n| --- | --- | --- |\n| unit | `make test` | Pasó |\n"),
    ("release", "Notas de versión · Ejemplo 1.0.0",
     "# Notas de versión · Ejemplo 1.0.0\n\n## Novedades\n\n- Primera versión de ejemplo\n\n## Correcciones\n\n- Ninguna\n"),
]


@router.post("/seed-examples")
def seed_examples(body: dict | None = None):
    pid = (body or {}).get("project_id") or GENERAL
    made = [upsert(pid, f"ejemplo-{t}.md", title, t, content, tags=["ejemplo"], author="ejemplo")["name"] for t, title, content in EXAMPLES]
    return {"created": made, "project_id": pid}


@router.delete("/seed-examples")
def remove_examples():
    n = 0
    for pid in [GENERAL, *_projects()]:
        d = _dir(pid)
        for f in d.glob("ejemplo-*.md") if d.is_dir() else []:
            if "ejemplo" in (_split(f.read_text(encoding="utf-8"))[0].get("tags") or []):
                f.unlink()
                n += 1
    publish("artifact.deleted", {"bulk": True})
    return {"deleted": n}


@router.get("")
def list_artifacts(project_id: Optional[str] = None, q: Optional[str] = None, type: Optional[str] = None):
    ids = [project_id] if project_id else [GENERAL, *sorted(_projects())]
    out = []
    for pid in ids:
        d = _dir(pid)
        if d.is_dir():
            for f in sorted(d.glob("*.md")):
                m = _meta(pid, f)
                if type and m["type"] != type:
                    continue
                if q and q.lower() not in f"{m['title']} {m['name']} {' '.join(map(str, m['tags']))}".lower():
                    continue
                out.append(m)
    out.sort(key=lambda m: m["updated"], reverse=True)
    return out


@router.get("/{project_id}/{name}")
def read_artifact(project_id: str, name: str):
    return _meta(project_id, _file(project_id, name), with_content=True)


@router.post("", status_code=201)
def create_artifact(body: ArtifactIn):
    d = _dir(body.project_id, create=True)
    name = body.name or f"{_slug(body.title)}.md"
    if not name.endswith(".md"):
        name += ".md"
    if not NAME_RE.match(name):
        raise HTTPException(400, "Nombre de archivo no válido (minúsculas, números, - _ .)")
    f = d / name
    if f.exists() and not body.overwrite:
        stem, i = f.stem, 2
        while (d / f"{stem}-{i}.md").exists():
            i += 1
        f = d / f"{stem}-{i}.md"
    meta_in, content = _split(body.content)  # si el contenido ya traía frontmatter, se fusiona
    meta = {**meta_in, "title": body.title, "project": body.project_id, "type": body.type,
            "tags": body.tags or meta_in.get("tags", []), "author": body.author or meta_in.get("author", ""),
            "created": meta_in.get("created") or _now(), "updated": _now()}
    if body.task_id is not None:
        with get_conn() as conn:
            t = conn.execute("SELECT id, code, title FROM tasks WHERE id = ?", (body.task_id,)).fetchone()
        if not t:
            raise HTTPException(404, f"La tarea {body.task_id} no existe")
        meta["task_id"] = t["id"]
        meta["task"] = f"{t['code'] or '#' + str(t['id'])} · {t['title']}"
    f.write_text(_compose(meta, content), encoding="utf-8")
    m = _meta(body.project_id, f)
    publish("artifact.created", m)
    return m


@router.put("/{project_id}/{name}")
def update_artifact(project_id: str, name: str, body: ArtifactUpdate):
    f = _file(project_id, name)
    meta, content = _split(f.read_text(encoding="utf-8"))
    if body.content is not None:
        extra, content = _split(body.content)
        meta.update(extra)
    for k in ("title", "type", "tags"):
        v = getattr(body, k)
        if v is not None:
            meta[k] = v
    meta["updated"] = _now()
    f.write_text(_compose(meta, content), encoding="utf-8")
    m = _meta(project_id, f)
    publish("artifact.updated", m)
    return m


@router.delete("/{project_id}/{name}")
def delete_artifact(project_id: str, name: str):
    f = _file(project_id, name)
    trash = ORCH_ROOT / "artifacts" / ".trash"
    trash.mkdir(parents=True, exist_ok=True)
    dest = trash / f"{project_id}__{datetime.now():%Y%m%d-%H%M%S}__{name}"
    f.rename(dest)  # papelera: se puede recuperar a mano
    publish("artifact.deleted", {"project_id": project_id, "name": name})
    return {"deleted": name, "trash": str(dest)}


def _unique(dest: Path) -> Path:
    if not dest.exists():
        return dest
    i = 1
    while (dest.with_name(f"{dest.stem} ({i}){dest.suffix}")).exists():
        i += 1
    return dest.with_name(f"{dest.stem} ({i}){dest.suffix}")


@router.post("/{project_id}/{name}/export")
def export_artifact(project_id: str, name: str, body: ExportIn):
    """Convierte el artefacto y lo copia a ~/Downloads con el formato pedido."""
    f = _file(project_id, name)
    m = _meta(project_id, f, with_content=True)
    DOWNLOADS.mkdir(parents=True, exist_ok=True)
    dest = _unique(DOWNLOADS / f"{_slug(m['title'])}.{body.format}")
    proj = _projects().get(project_id, {}).get("name", "General")
    meta_line = f"{proj} · {m['type']} · actualizado {m['updated'][:10]}"
    from .. import settings as _settings
    from .projects import find_project_report_icon
    import base64
    import mimetypes
    design = _settings.load().get("report")
    proj_obj = _projects().get(project_id, {})
    icon_file = find_project_report_icon(project_id, proj_obj.get("path", "")) if project_id != "general" else None
    logo_data_uri = ""
    if icon_file and icon_file.is_file():
        mime = mimetypes.guess_type(str(icon_file))[0] or "image/png"
        b64 = base64.b64encode(icon_file.read_bytes()).decode("ascii")
        logo_data_uri = f"data:{mime};base64,{b64}"
    try:
        if body.format == "pdf":
            export.to_pdf(m["content"], m["title"], dest, meta_line, design=design, logo_data_uri=logo_data_uri)
        elif body.format == "docx":
            export.to_docx(m["content"], m["title"], dest, meta_line)
        else:
            dest.write_text(m["raw"], encoding="utf-8")
    except (RuntimeError, subprocess.SubprocessError, OSError) as e:
        raise HTTPException(500, f"No se pudo exportar: {e}")
    if body.reveal:
        subprocess.run(["open", "-R", str(dest)], capture_output=True, timeout=5)
    publish("artifact.exported", {"project_id": project_id, "name": name, "format": body.format, "path": str(dest)})
    return {"path": str(dest), "format": body.format, "size": dest.stat().st_size}


@router.post("/reveal")
def reveal(body: dict):
    """Muestra un archivo exportado en Finder (solo dentro de ~/Downloads)."""
    p = Path(str(body.get("path", ""))).expanduser().resolve()
    if DOWNLOADS.resolve() not in p.parents or not p.exists():
        raise HTTPException(400, "Solo archivos dentro de ~/Downloads")
    subprocess.run(["open", "-R", str(p)], capture_output=True, timeout=5)
    return {"revealed": str(p)}
