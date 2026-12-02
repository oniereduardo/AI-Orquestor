"""Acciones propias del usuario: un ejecutable con argumentos (sin intérprete de shell) que se lanza desde el panel.

Registro en ~/.ai-orchestrator/actions/actions.json. Marcadores en los argumentos: {PROJECT_ROOT}, {PROJECT_ID}, {ORCH_ROOT}.
"""
import json
import re
import shutil
import subprocess
import time
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..config import ORCH_ROOT
from ..db import get_conn
from ..events import publish
from .projects import get_project_or_404

router = APIRouter(prefix="/api/custom-actions", tags=["custom-actions"])
REGISTRY = ORCH_ROOT / "actions" / "actions.json"
BAD_CMD = re.compile(r"[\s;|&$`<>(){}]")


def _load() -> list[dict]:
    if not REGISTRY.exists():
        return []
    try:
        return json.loads(REGISTRY.read_text(encoding="utf-8")).get("actions", [])
    except (json.JSONDecodeError, AttributeError):
        return []


def _save(actions: list[dict]) -> None:
    REGISTRY.parent.mkdir(parents=True, exist_ok=True)
    if REGISTRY.exists():
        shutil.copy2(REGISTRY, REGISTRY.with_suffix(".json.bak"))
    REGISTRY.write_text(json.dumps({"actions": actions}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


class ActionIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    description: str = Field("", max_length=400)
    command: str = Field(..., min_length=1, max_length=200)
    args: list[str] = []
    needs_project: bool = Field(False, description="preguntar el proyecto al ejecutar")
    project_id: Optional[str] = Field(None, description="proyecto fijo por defecto")
    cwd: str = Field("project", pattern="^(project|orch)$")
    external: bool = Field(False, description="toca servicios externos: exige confirmación al ejecutar")
    save_artifact: bool = False
    timeout: int = Field(120, ge=5, le=600)


class ActionPatch(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=80)
    description: Optional[str] = Field(None, max_length=400)
    command: Optional[str] = Field(None, min_length=1, max_length=200)
    args: Optional[list[str]] = None
    needs_project: Optional[bool] = None
    project_id: Optional[str] = None
    cwd: Optional[str] = Field(None, pattern="^(project|orch)$")
    external: Optional[bool] = None
    save_artifact: Optional[bool] = None
    timeout: Optional[int] = Field(None, ge=5, le=600)


def _check_command(cmd: str) -> None:
    if BAD_CMD.search(cmd):
        raise HTTPException(400, "El comando debe ser un único ejecutable (los argumentos van aparte, sin ; | & $ …)")


def _public(a: dict) -> dict:
    mode = "ask" if a.get("needs_project") else ("fixed" if a.get("project_id") else "none")
    return {**a, "available": bool(shutil.which(a["command"])), "project_mode": mode,
            "requires_project": mode == "ask" or (mode == "none" and any("{PROJECT_" in x for x in a.get("args", [])))}


def _find(actions: list[dict], aid: str) -> dict:
    a = next((x for x in actions if x["id"] == aid), None)
    if not a:
        raise HTTPException(404, f"Acción '{aid}' no existe")
    return a


@router.get("")
def list_actions():
    return {"actions": [_public(a) for a in _load()], "registry": str(REGISTRY)}


@router.post("", status_code=201)
def create_action(body: ActionIn):
    _check_command(body.command)
    actions = _load()
    aid = re.sub(r"[^a-z0-9]+", "-", body.name.lower()).strip("-") or "accion"
    if any(a["id"] == aid for a in actions):
        raise HTTPException(409, f"Ya existe una acción con id '{aid}'")
    a = {"id": aid, **body.model_dump()}
    actions.append(a)
    _save(actions)
    publish("action.created", {"id": aid})
    return _public(a)


@router.put("/{aid}")
def edit_action(aid: str, body: ActionPatch):
    changes = body.model_dump(exclude_none=True)
    if "command" in changes:
        _check_command(changes["command"])
    actions = _load()
    a = _find(actions, aid)
    a.update(changes)
    _save(actions)
    publish("action.updated", {"id": aid})
    return _public(a)


@router.delete("/{aid}")
def delete_action(aid: str):
    actions = _load()
    _find(actions, aid)
    _save([x for x in actions if x["id"] != aid])
    publish("action.deleted", {"id": aid})
    return {"deleted": aid, "backup": str(REGISTRY.with_suffix(".json.bak"))}


class RunIn(BaseModel):
    project_id: Optional[str] = None
    confirm: bool = False


@router.post("/{aid}/run")
def run_action(aid: str, body: RunIn):
    a = _find(_load(), aid)
    if a.get("external") and not body.confirm:
        raise HTTPException(409, "Esta acción toca servicios externos; reenvía con confirm=true")
    if not shutil.which(a["command"]):
        raise HTTPException(400, f"No se encuentra '{a['command']}' en este equipo")
    variables = {"ORCH_ROOT": str(ORCH_ROOT)}
    project = None
    pid = body.project_id or a.get("project_id")
    if a.get("needs_project") and not body.project_id:
        raise HTTPException(400, "Elige el proyecto en el que ejecutar la acción")
    if pid:
        with get_conn() as conn:
            project = get_project_or_404(conn, pid)
        variables |= {"PROJECT_ROOT": project["path"], "PROJECT_ID": project["id"]}
    elif any("{PROJECT_" in x for x in a.get("args", [])):
        raise HTTPException(400, "Esta acción necesita un proyecto")
    args = []
    for x in a.get("args", []):
        for k, v in variables.items():
            x = x.replace("{" + k + "}", v)
        if re.search(r"\{(PROJECT_ROOT|PROJECT_ID|ORCH_ROOT)\}", x):
            raise HTTPException(400, "Esta acción necesita un proyecto")
        args.append(x)
    cwd = project["path"] if project and a.get("cwd", "project") == "project" else str(ORCH_ROOT)
    t0 = time.monotonic()
    try:
        p = subprocess.run([a["command"], *args], cwd=cwd, capture_output=True, text=True, timeout=a.get("timeout", 120))
        code, out, err = p.returncode, p.stdout, p.stderr
    except subprocess.TimeoutExpired as e:
        code, out, err = None, (e.stdout or b"").decode(errors="ignore") if isinstance(e.stdout, bytes) else (e.stdout or ""), \
            f"Se superó el tiempo límite de {a.get('timeout', 120)} s"
    result = {"id": aid, "ok": code == 0, "exit_code": code, "duration_ms": round((time.monotonic() - t0) * 1000),
              "command": [a["command"], *args], "stdout": out[-20000:], "stderr": err[-5000:]}
    if a.get("save_artifact") and code == 0:
        from .artifacts import upsert
        stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M")
        body_md = f"# {a['name']}\n\n> Generado por una acción propia el {stamp} UTC.\n\n```text\n{out[-20000:]}\n```\n"
        art = upsert(project["id"] if project else "general", f"accion-{aid}.md", a["name"], "documento", body_md,
                     author="acción propia", tags=["accion"])
        result["artifact"] = art["path"]
    publish("action.finished", {"id": aid, "ok": result["ok"]})
    return result
