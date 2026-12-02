"""Plantillas de módulo (ver services/module_templates): catálogo, destino, vista previa y generación."""
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..db import get_conn, row
from ..events import publish
from ..services import module_templates as mt

router = APIRouter(prefix="/api/templates", tags=["templates"])


class GenerateIn(BaseModel):
    project_id: str
    target: str = ""            # carpeta del componente («.», «backend»…); vacío = la única que encaja
    values: dict[str, str] = {}


def _template(tid: str) -> dict:
    try:
        return mt.get(tid)
    except KeyError:
        raise HTTPException(404, f"Plantilla '{tid}' no existe") from None


def _project(pid: str) -> dict:
    with get_conn() as conn:
        p = row(conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone())
    if not p:
        raise HTTPException(404, f"Proyecto '{pid}' no existe")
    return p


def _strip(t: dict) -> dict:
    return {k: v for k, v in t.items() if k != "dir"}


@router.get("")
def list_templates():
    return {"templates": [_strip(t) for t in mt.all_templates()], "dir": str(mt.TEMPLATES_DIR)}


@router.get("/{tid}/targets")
def targets(tid: str, project_id: str):
    t, p = _template(tid), _project(project_id)
    return {"targets": mt.targets(t, Path(p["path"]).expanduser(), p.get("analyzer") or "auto")}


def _plan(tid: str, body: GenerateIn) -> dict:
    t, p = _template(tid), _project(body.project_id)
    try:
        return mt.plan(t, Path(p["path"]).expanduser(), body.target, body.values, p.get("analyzer") or "auto")
    except mt.TemplateError as e:
        raise HTTPException(400, str(e)) from e


@router.post("/{tid}/preview")
def preview(tid: str, body: GenerateIn):
    return mt.public(_plan(tid, body))


@router.post("/{tid}/generate")
def generate(tid: str, body: GenerateIn):
    out = mt.generate(_plan(tid, body))
    publish("template.generated", {"template": tid, "project_id": body.project_id, "created": len(out["created"])})
    return out
