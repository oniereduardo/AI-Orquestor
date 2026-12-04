import json
import re
from pathlib import Path
from typing import Any, Literal, Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from ..db import get_conn, now, row, rows
from ..events import publish
from ..schemas import LogIn, PlanIn, SubtaskIn, TaskIn, TaskPatch, TestRunIn
from .projects import get_project_or_404
from .repo import SEP, _git

router = APIRouter(prefix="/api", tags=["tasks"])


def get_task_or_404(conn, task_id: int, include_deleted: bool = False) -> dict:
    sql = "SELECT * FROM tasks WHERE id=?" + ("" if include_deleted else " AND deleted_at IS NULL")
    t = row(conn.execute(sql, (task_id,)).fetchone())
    if not t:
        raise HTTPException(404, f"Tarea {task_id} no existe")
    return t


def add_log(conn, *, project_id, task_id, message, kind="log", level="info", agent="", data=None,
            source="api", created_at=None) -> dict:
    cur = conn.execute(
        "INSERT INTO task_logs(project_id,task_id,kind,level,agent,message,data,source,created_at)"
        " VALUES(?,?,?,?,?,?,?,?,?)",
        (project_id, task_id, kind, level, agent, message, json.dumps(data or {}, ensure_ascii=False),
         source, created_at or now()))
    return row(conn.execute("SELECT * FROM task_logs WHERE id=?", (cur.lastrowid,)).fetchone()) or {}


def insert_task(conn, body: dict) -> dict:
    ts = now()
    cur = conn.execute(
        "INSERT INTO tasks(project_id,parent_id,code,title,description,status,priority,agent,plan,tags,files,"
        "sprint,estimated_hours,position,created_at,updated_at,completed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (body["project_id"], body.get("parent_id"), body.get("code") or None, body["title"],
         body.get("description", ""), body.get("status", "pending"), body.get("priority", "medium"),
         body.get("agent", ""), body.get("plan", ""), json.dumps(body.get("tags", []), ensure_ascii=False),
         json.dumps(body.get("files", []), ensure_ascii=False), (body.get("sprint") or "").strip(),
         body.get("estimated_hours"), body.get("position", 0), ts, ts, ts if body.get("status") == "done" else None))
    return get_task_or_404(conn, cur.lastrowid)


def _deps_for(conn, task_id: int) -> dict:
    blocked_by = rows(conn.execute(
        """SELECT t.id, t.code, t.title, t.status, t.project_id
           FROM task_deps d JOIN tasks t ON t.id=d.depends_on_id
           WHERE d.task_id=? AND t.deleted_at IS NULL
           ORDER BY t.status='done', t.id""", (task_id,)))
    blocks = rows(conn.execute(
        """SELECT t.id, t.code, t.title, t.status, t.project_id
           FROM task_deps d JOIN tasks t ON t.id=d.task_id
           WHERE d.depends_on_id=? AND t.deleted_at IS NULL
           ORDER BY t.status='done', t.id""", (task_id,)))
    return {"blocked_by": blocked_by, "blocks": blocks}


def _creates_cycle(conn, task_id: int, depends_on_id: int) -> bool:
    seen, stack = {task_id}, [depends_on_id]
    while stack:
        cur = stack.pop()
        if cur in seen:
            return True
        seen.add(cur)
        for r in conn.execute("SELECT depends_on_id FROM task_deps WHERE task_id=?", (cur,)):
            stack.append(r[0])
    return False


def _with_children(conn, t: dict) -> dict:
    t["subtasks"] = rows(conn.execute("SELECT * FROM tasks WHERE parent_id=? AND deleted_at IS NULL ORDER BY position, id", (t["id"],)))
    return t


@router.get("/tasks")
def list_tasks(project_id: Optional[str] = None, status: Optional[str] = None, agent: Optional[str] = None,
               sprint: Optional[str] = None, q: Optional[str] = None, parent_id: Optional[int] = None,
               top_level: bool = Query(True, description="solo tareas raíz (sin parent)"),
               include_subtasks: bool = False, limit: int = Query(500, le=5000)):
    where, args = ["deleted_at IS NULL"], []
    if project_id:
        where.append("project_id=?"); args.append(project_id)
    if status:
        statuses = status.split(",")
        where.append(f"status IN ({','.join('?' * len(statuses))})"); args += statuses
    if agent:
        where.append("agent LIKE ?"); args.append(f"%{agent}%")
    if sprint is not None:
        where.append("sprint=?"); args.append(sprint)
    if q:
        where.append("(title LIKE ? OR code LIKE ? OR description LIKE ?)"); args += [f"%{q}%"] * 3
    if parent_id is not None:
        where.append("parent_id=?"); args.append(parent_id)
    elif top_level:
        where.append("parent_id IS NULL")
    sql = "SELECT * FROM tasks WHERE " + " AND ".join(where)
    sql += " ORDER BY updated_at DESC, id DESC LIMIT ?"
    with get_conn() as conn:
        result = rows(conn.execute(sql, (*args, limit)))
        if result:
            ids = [t["id"] for t in result]
            counts = {r["parent_id"]: (r["total"], r["done"]) for r in conn.execute(
                f"SELECT parent_id, COUNT(*) total, SUM(status='done') done FROM tasks "
                f"WHERE deleted_at IS NULL AND parent_id IN ({','.join('?' * len(ids))}) GROUP BY parent_id", ids)}
            open_blockers: dict[int, list[dict]] = {}
            for r in rows(conn.execute(
                f"""SELECT d.task_id, t.id, t.code, t.title, t.status
                    FROM task_deps d JOIN tasks t ON t.id=d.depends_on_id
                    WHERE d.task_id IN ({','.join('?' * len(ids))}) AND t.deleted_at IS NULL AND t.status!='done'
                    ORDER BY t.id""", ids)):
                open_blockers.setdefault(r["task_id"], []).append({k: r[k] for k in ("id", "code", "title", "status")})
            for t in result:
                total, done = counts.get(t["id"], (0, 0))
                t["subtask_total"], t["subtask_done"] = total, done or 0
                t["blocked_by"] = open_blockers.get(t["id"], [])
                if include_subtasks:
                    _with_children(conn, t)
        return result


@router.post("/tasks", status_code=201)
def create_task(body: TaskIn):
    with get_conn() as conn:
        get_project_or_404(conn, body.project_id)
        if body.parent_id:
            get_task_or_404(conn, body.parent_id)
        if body.code and conn.execute("SELECT 1 FROM tasks WHERE project_id=? AND code=? AND deleted_at IS NULL",
                                      (body.project_id, body.code)).fetchone():
            raise HTTPException(409, f"Ya existe la tarea {body.code} en {body.project_id}")
        t = insert_task(conn, body.model_dump())
        add_log(conn, project_id=t["project_id"], task_id=t["id"], kind="status", agent=body.agent,
                message=f"Tarea creada en estado {t['status']}")
    publish("task.created", t)
    return t


@router.get("/tasks/sprints")
def list_sprints(project_id: Optional[str] = None):
    where = ["deleted_at IS NULL", "sprint != ''"]
    args = []
    if project_id:
        where.append("project_id=?"); args.append(project_id)
    with get_conn() as conn:
        return [r[0] for r in conn.execute(
            "SELECT DISTINCT sprint FROM tasks WHERE " + " AND ".join(where) + " ORDER BY sprint DESC", args
        )]


@router.get("/tasks/next-code")
def next_code(project_id: str):
    """Siguiente código libre del proyecto (prefijo de la última tarea + número más alto + 1), p. ej. NP-041."""
    with get_conn() as conn:
        get_project_or_404(conn, project_id)
        codes = [r[0] for r in conn.execute(
            "SELECT code FROM tasks WHERE project_id=? AND parent_id IS NULL AND deleted_at IS NULL AND code IS NOT NULL AND code!='' "
            "ORDER BY created_at DESC, id DESC", (project_id,))]
    parsed = [m.groups() for c in codes if (m := re.fullmatch(r"([A-Za-z0-9]+-)(\d+)", c))]
    if not parsed:
        prefix = re.sub(r"[^A-Z]", "", project_id.upper())[:3] or "T"
        return {"code": f"{prefix}-001", "prefix": f"{prefix}-"}
    prefix = parsed[0][0]
    nums = [n for p, n in parsed if p == prefix]
    width = max(len(n) for n in nums)
    return {"code": f"{prefix}{int(max(nums, key=int)) + 1:0{width}d}", "prefix": prefix}


@router.get("/tasks/by-code/{project_id}/{code}")
def get_task_by_code(project_id: str, code: str):
    with get_conn() as conn:
        t = row(conn.execute("SELECT * FROM tasks WHERE project_id=? AND code=? AND deleted_at IS NULL", (project_id, code)).fetchone())
        if not t:
            raise HTTPException(404, f"No existe {code} en {project_id}")
        return get_task(t["id"])


@router.get("/tasks/{task_id}")
def get_task(task_id: int):
    with get_conn() as conn:
        t = _with_children(conn, get_task_or_404(conn, task_id))
        t["logs"] = rows(conn.execute(
            "SELECT * FROM task_logs WHERE task_id=? OR task_id IN (SELECT id FROM tasks WHERE parent_id=?)"
            " ORDER BY created_at DESC, id DESC LIMIT 300", (task_id, task_id)))
        t["messages"] = rows(conn.execute("SELECT * FROM messages WHERE task_id=? ORDER BY created_at, id", (task_id,)))
        t["tests"] = rows(conn.execute(
            "SELECT * FROM test_runs WHERE task_id=? OR task_id IN (SELECT id FROM tasks WHERE parent_id=?)"
            " ORDER BY created_at DESC", (task_id, task_id)))
        t.update(_deps_for(conn, task_id))
        return t


class DepIn(BaseModel):
    depends_on_id: int


@router.get("/tasks/{task_id}/deps")
def get_task_deps(task_id: int):
    with get_conn() as conn:
        get_task_or_404(conn, task_id)
        return _deps_for(conn, task_id)


@router.post("/tasks/{task_id}/deps", status_code=201)
def add_task_dep(task_id: int, body: DepIn):
    if task_id == body.depends_on_id:
        raise HTTPException(400, "Una tarea no puede depender de sí misma")
    with get_conn() as conn:
        t = get_task_or_404(conn, task_id)
        dep = get_task_or_404(conn, body.depends_on_id)
        if _creates_cycle(conn, task_id, body.depends_on_id):
            raise HTTPException(409, "Esa dependencia crearía un ciclo")
        conn.execute("INSERT OR IGNORE INTO task_deps(task_id, depends_on_id, created_at) VALUES(?,?,?)",
                     (task_id, body.depends_on_id, now()))
        conn.execute("UPDATE tasks SET updated_at=? WHERE id=?", (now(), task_id))
        out = _deps_for(conn, task_id)
    publish("task.updated", {"id": task_id, "project_id": t["project_id"], "depends_on_id": dep["id"]})
    return out


@router.delete("/tasks/{task_id}/deps/{depends_on_id}")
def remove_task_dep(task_id: int, depends_on_id: int):
    with get_conn() as conn:
        t = get_task_or_404(conn, task_id)
        conn.execute("DELETE FROM task_deps WHERE task_id=? AND depends_on_id=?", (task_id, depends_on_id))
        conn.execute("UPDATE tasks SET updated_at=? WHERE id=?", (now(), task_id))
        out = _deps_for(conn, task_id)
    publish("task.updated", {"id": task_id, "project_id": t["project_id"]})
    return out


def _patch(conn, task_id: int, changes: dict, note: Optional[str] = None, agent: str = "", commits: Optional[list[str]] = None) -> dict:
    before = get_task_or_404(conn, task_id)
    raw_files = list(changes["files"]) if "files" in changes and isinstance(changes["files"], list) else None
    if not changes and not commits and not note:
        return before
    if changes:
        for k in ("tags", "files"):
            if k in changes:
                changes[k] = json.dumps(changes[k], ensure_ascii=False)
        if "status" in changes:
            changes["completed_at"] = now() if changes["status"] == "done" else None
        sets = ", ".join(f"{k}=?" for k in changes)
        conn.execute(f"UPDATE tasks SET {sets}, updated_at=? WHERE id=?", (*changes.values(), now(), task_id))
    after = get_task_or_404(conn, task_id)
    if "status" in changes and before["status"] != after["status"]:
        log_data: dict[str, Any] = {"from": before["status"], "to": after["status"]}
        if raw_files:
            log_data["files"] = raw_files
        if commits:
            log_data["commits"] = commits
        add_log(conn, project_id=after["project_id"], task_id=task_id, kind="status",
                level="success" if after["status"] == "done" else "info", agent=agent or after["agent"],
                message=f"Estado: {before['status']} → {after['status']}" + (f" — {note}" if note else ""),
                data=log_data)
        from ..services import notifications as _notif
        who = agent or after["agent"] or "Agente"
        ref = after["code"] or f"#{task_id}"
        status_names = {
            "pending": "Pendiente",
            "planning": "Planificación",
            "in_progress": "Implementación",
            "testing": "Pruebas / QA",
            "done": "Completada",
        }
        if after["status"] == "done":
            _notif.create(
                f"{who} completó {ref}",
                after["title"],
                kind="task_done",
                agent=who,
                project_id=after["project_id"],
                task_id=task_id,
                link=f"tasks:{task_id}",
                level="success",
                conn=conn,
            )
        else:
            st_lbl = status_names.get(after["status"], after["status"])
            _notif.create(
                f"{ref} → {st_lbl}",
                f"{after['title']} ({who})",
                kind="task_status",
                agent=who,
                project_id=after["project_id"],
                task_id=task_id,
                link=f"tasks:{task_id}",
                level="info",
                conn=conn,
            )
    elif note or commits or raw_files:
        extra_data: dict[str, Any] = {}
        if raw_files:
            extra_data["files"] = raw_files
        if commits:
            extra_data["commits"] = commits
        add_log(conn, project_id=after["project_id"], task_id=task_id, kind="note", agent=agent,
                message=note or "Archivos y commits vinculados", data=extra_data)
    if after["parent_id"] and "status" in changes:
        _rollup_parent(conn, after["parent_id"])
    return after


def _rollup_parent(conn, parent_id: int) -> None:
    """Si todas las subtareas están done, la tarea padre pasa a testing (no a done: el cierre lo decide QA)."""
    stats = conn.execute("SELECT COUNT(*) n, SUM(status='done') d, SUM(status!='pending') s FROM tasks "
                         "WHERE parent_id=? AND deleted_at IS NULL", (parent_id,)).fetchone()
    parent = get_task_or_404(conn, parent_id)
    if parent["status"] == "pending" and stats["s"]:
        _patch(conn, parent_id, {"status": "in_progress"}, note="Arranca la primera subtarea")
    elif stats["n"] and stats["n"] == stats["d"] and parent["status"] in ("pending", "planning", "in_progress"):
        _patch(conn, parent_id, {"status": "testing"}, note="Todas las subtareas completadas")


class BulkTaskPatch(BaseModel):
    ids: list[int]
    status: Optional[Literal["pending", "planning", "in_progress", "testing", "done"]] = None
    agent: Optional[str] = None
    sprint: Optional[str] = None
    note: Optional[str] = None


@router.post("/tasks/bulk")
def bulk_update_tasks(body: BulkTaskPatch):
    """Mueve de fase o reasigna varias tareas a la vez desde la selección múltiple del tablero."""
    if not body.ids:
        raise HTTPException(400, "Selecciona al menos una tarea")
    changes = body.model_dump(exclude_none=True, exclude={"ids", "note"})
    if not changes:
        raise HTTPException(400, "Indica qué cambio aplicar")
    updated = []
    with get_conn() as conn:
        for tid in dict.fromkeys(body.ids):
            if conn.execute("SELECT 1 FROM tasks WHERE id=? AND deleted_at IS NULL", (tid,)).fetchone():
                t = _patch(conn, tid, dict(changes), note=body.note or "Cambio en lote desde el tablero")
                updated.append(t["id"])
    if updated:
        publish("task.updated", {"bulk": True, "ids": updated, **changes})
    return {"updated": len(updated), "ids": updated}


@router.patch("/tasks/{task_id}")
def update_task(task_id: int, body: TaskPatch):
    from .actions import notify_if_closed
    changes = body.model_dump(exclude_none=True)
    note = changes.pop("note", None)
    commits = changes.pop("commits", None)
    with get_conn() as conn:
        before = get_task_or_404(conn, task_id)
        t = _patch(conn, task_id, changes, note=note, agent=body.agent or "", commits=commits)
    publish("task.updated", t)
    if before["status"] != "done" and t["status"] == "done" and not t["parent_id"]:
        notify_if_closed("done", "Tarea completada", f"{t['code'] or '#' + str(t['id'])} · {t['title']}")
    return t


@router.delete("/tasks/{task_id}")
def delete_task(task_id: int):
    ts = now()
    with get_conn() as conn:
        t = get_task_or_404(conn, task_id)
        conn.execute("UPDATE tasks SET deleted_at=?, updated_at=? WHERE id=?", (ts, ts, task_id))
        conn.execute("UPDATE tasks SET deleted_at=?, updated_at=? WHERE parent_id=? AND deleted_at IS NULL",
                     (ts, ts, task_id))
    publish("task.deleted", {"id": task_id, "project_id": t["project_id"], "deleted_at": ts})
    return {"deleted": task_id, "deleted_at": ts}


@router.post("/tasks/{task_id}/subtasks", status_code=201)
def create_subtask(task_id: int, body: SubtaskIn):
    with get_conn() as conn:
        parent = get_task_or_404(conn, task_id)
        pos = conn.execute("SELECT COALESCE(MAX(position),0)+1 FROM tasks WHERE parent_id=?", (task_id,)).fetchone()[0]
        data = body.model_dump()
        data.update(project_id=parent["project_id"], parent_id=task_id, position=pos,
                    priority=body.priority or parent["priority"])
        t = insert_task(conn, data)
        add_log(conn, project_id=t["project_id"], task_id=task_id, kind="log", agent=body.agent,
                message=f"Subtarea registrada: {t['code'] or ''} {t['title']}".strip())
    publish("task.created", t)
    return t


@router.post("/tasks/{task_id}/plan")
def set_plan(task_id: int, body: PlanIn):
    from .actions import notify_if_closed
    with get_conn() as conn:
        t = get_task_or_404(conn, task_id)
        changes: dict[str, Any] = {"plan": body.plan, "review_state": "pending_review" if needs_review(t) else ""}
        if body.estimated_hours is not None:
            changes["estimated_hours"] = body.estimated_hours
        elif t.get("estimated_hours") is None:
            m = re.search(r"(?:estimad[oa]|duraci[oó]n|tiempo|effort|estimate)[^0-9]{0,20}(\d+(?:[.,]\d+)?)\s*h\b", body.plan, re.I)
            if m:
                changes["estimated_hours"] = float(m.group(1).replace(",", "."))
        if body.set_status and t["status"] == "pending":
            changes["status"] = "planning"
        t = _patch(conn, task_id, changes, agent=body.agent)
        add_log(conn, project_id=t["project_id"], task_id=task_id, kind="plan", agent=body.agent,
                message="Plan de implementación actualizado" + (f" ({t['estimated_hours']:g} h)" if t.get("estimated_hours") else ""),
                data={"plan": body.plan, "estimated_hours": t.get("estimated_hours")})
        _plan_artifact(conn, t, body.agent)
    publish("task.updated", t)
    if t.get("review_state") == "pending_review":
        who = f" — {body.agent}" if body.agent else ""
        notify_if_closed("reviews", "Plan listo para aprobar", f"{t['code'] or '#' + str(t['id'])} · {t['title']}{who}")
    return t


# ---------- artefactos automáticos (diseño: «aparecen en cuanto una tarea cierra una fase») ----------
STATUS_ES = {"pending": "Pendiente", "planning": "Planificación", "in_progress": "Implementación", "testing": "Pruebas / QA", "done": "Completada"}


def _art_name(prefix: str, t: dict) -> str:
    from .artifacts import slug
    return f"{prefix}-{slug(t['code'] or str(t['id']))}.md"


def _plan_artifact(conn, t: dict, agent: str) -> None:
    from .artifacts import upsert
    subs = rows(conn.execute("SELECT title, status, agent FROM tasks WHERE parent_id=? AND deleted_at IS NULL ORDER BY position, id", (t["id"],)))
    est = f"  \n**Tiempo estimado:** {t['estimated_hours']:g} h" if t.get("estimated_hours") else ""
    body = [f"# Plan técnico · {t['title']}", "",
            f"**Tarea:** {t['code'] or '#' + str(t['id'])}  ", f"**Fase actual:** {STATUS_ES[t['status']]}  ",
            f"**Generado por:** {agent or t['agent'] or 'agente'}{est}", ""]
    if t["description"]:
        body += ["## Objetivo", "", t["description"], ""]
    body += ["## Plan", "", t["plan"].strip(), ""]
    if subs:
        body += ["## Subtareas", ""] + [f"- [{'x' if s['status'] == 'done' else ' '}] {s['title']}" + (f" — **{s['agent']}**" if s["agent"] else "") for s in subs]
    upsert(t["project_id"], _art_name("plan", t), f"Plan técnico · {t['title']}", "plan", "\n".join(body) + "\n",
           task=t["code"] or f"#{t['id']}", task_id=t["id"], author=agent or t["agent"] or "")


def _qa_artifact(conn, t: dict, agent: str) -> None:
    from .artifacts import upsert
    runs = rows(conn.execute(
        "SELECT * FROM test_runs WHERE task_id=? OR task_id IN (SELECT id FROM tasks WHERE parent_id=?) ORDER BY created_at DESC",
        (t["id"], t["id"])))
    if not runs:
        return
    last = runs[0]
    ok = last["status"] == "passed"
    label = {"passed": "Pasó", "failed": "Falló", "error": "Error", "skipped": "Omitido"}
    body = [f"# Reporte QA · {t['title']}", "",
            f"**Tarea:** {t['code'] or '#' + str(t['id'])}  ", f"**Última ejecución:** {last['created_at'][:16].replace('T', ' ')} UTC  ",
            f"**Agente:** {last['agent'] or agent or '—'}", "", "## Resultado", "",
            f"> [!{'TIP' if ok else 'CAUTION'}]",
            f"> {label[last['status']]}: {last['passed']} en verde, {last['failed']} fallidos, {last['skipped']} omitidos"
            + (f" · {last['duration_ms'] / 1000:.1f} s" if last["duration_ms"] else ""), "",
            "## Ejecuciones", "", "| Fecha | Suite | Comando | Resultado | ✓ | ✗ | ⊘ |", "| --- | --- | --- | --- | --- | --- | --- |"]
    for r in runs[:20]:
        res = label[r["status"]] if r["status"] == "passed" else f"**{label[r['status']]}**"
        body.append(f"| {r['created_at'][:16].replace('T', ' ')} | {r['suite'] or '—'} | `{r['command'] or '—'}` | {res} | {r['passed']} | {r['failed']} | {r['skipped']} |")
    if last["output"]:
        out = last["output"][-4000:].replace("```", "ˋˋˋ")
        body += ["", "## Salida de la última ejecución", "", "```text", out.rstrip(), "```"]
    upsert(t["project_id"], _art_name("qa", t), f"Reporte QA · {t['title']}", "qa", "\n".join(body) + "\n",
           task=t["code"] or f"#{t['id']}", task_id=t["id"], author=last["agent"] or agent or "")


def needs_review(t: dict) -> bool:
    from .. import settings
    policy = settings.load().get("plan_review", "high")
    return policy == "always" or (policy == "high" and t["priority"] in ("high", "critical"))


class ReviewIn(BaseModel):
    decision: Literal["approve", "changes"]
    comment: str = ""
    reviewer: str = "Usuario"


@router.post("/tasks/{task_id}/review")
def review_plan(task_id: int, body: ReviewIn):
    """Aprobar el plan (la tarea pasa a Implementación) o pedir cambios (vuelve al agente con el comentario)."""
    from .agents import create_message
    with get_conn() as conn:
        t = get_task_or_404(conn, task_id)
        if not t["plan"]:
            raise HTTPException(409, "La tarea no tiene plan que revisar")
        if body.decision == "changes" and not body.comment.strip():
            raise HTTPException(400, "Explica qué cambios pides")
        target = t["agent"] or "*"
        if body.decision == "approve":
            changes = {"review_state": "approved", "reviewed_at": now()}
            if t["status"] in ("pending", "planning"):
                changes["status"] = "in_progress"
            t = _patch(conn, task_id, changes, agent=body.reviewer)
            add_log(conn, project_id=t["project_id"], task_id=task_id, kind="decision", level="success", agent=body.reviewer,
                    message="Plan aprobado" + (f": {body.comment}" if body.comment.strip() else ""))
            msg = create_message(conn, body="Plan aprobado. Puedes implementar." + (f"\n\n{body.comment}" if body.comment.strip() else ""),
                                 sender=body.reviewer, recipient=target, task_id=task_id, kind="approval")
        else:
            t = _patch(conn, task_id, {"review_state": "changes_requested", "reviewed_at": now(),
                                       **({"status": "planning"} if t["status"] == "pending" else {})}, agent=body.reviewer)
            add_log(conn, project_id=t["project_id"], task_id=task_id, kind="decision", level="warn", agent=body.reviewer,
                    message=f"Cambios pedidos en el plan: {body.comment}")
            msg = create_message(conn, body=body.comment, sender=body.reviewer, recipient=target, task_id=task_id, kind="changes")
    publish("task.updated", t)
    publish("message.created", msg)
    return {"task": t, "message": msg}


@router.get("/tasks/{task_id}/logs")
def list_logs(task_id: int, limit: int = 200):
    with get_conn() as conn:
        get_task_or_404(conn, task_id)
        return rows(conn.execute("SELECT * FROM task_logs WHERE task_id=? ORDER BY created_at DESC, id DESC LIMIT ?",
                                 (task_id, limit)))


@router.get("/tasks/{task_id}/commits")
def list_task_commits(task_id: int, limit: int = Query(50, le=200)):
    """Commits del repositorio del proyecto vinculados a la tarea (por código, #id o hashes registrados)."""
    with get_conn() as conn:
        t = get_task_or_404(conn, task_id)
        p = get_project_or_404(conn, t["project_id"])
        logs = rows(conn.execute("SELECT data FROM task_logs WHERE task_id=?", (task_id,)))
    code = (t.get("code") or "").strip()
    is_git = (Path(p["path"]) / ".git").exists()
    if not is_git:
        return {"task_id": task_id, "code": code or None, "is_git": False, "commits": [], "files": []}

    # 1. Buscar en git commits cuyo mensaje mencione el código (ej. S2S-025) o #<id> (ej. #779)
    patterns: list[tuple[str, re.Pattern[str]]] = []
    if code:
        ere_code = re.sub(r"([\\.^$*+?()[\]{}|])", r"\\\1", code)
        patterns.append((f"(^|[^A-Za-z0-9]){ere_code}([^A-Za-z0-9]|$)",
                         re.compile(rf"(?<![A-Za-z0-9]){re.escape(code)}(?![A-Za-z0-9])", re.IGNORECASE)))
    id_tok = f"#{task_id}"
    patterns.append((rf"(^|[^A-Za-z0-9])#{task_id}([^0-9]|$)",
                     re.compile(rf"(?<![A-Za-z0-9]){re.escape(id_tok)}(?![0-9])")))

    ere_grep = "|".join(f"({ere})" for ere, _ in patterns)
    raw = _git(
        p["path"], "log", "--all", "-n", str(limit), "-i", "-E", f"--grep={ere_grep}",
        f"--pretty=format:%H{SEP}%h{SEP}%s{SEP}%an{SEP}%aI{SEP}%D{SEP}%b\x1e",
    )
    commits: list[dict[str, Any]] = []
    seen_hashes: set[str] = set()
    for rec in raw.split("\x1e"):
        rec = rec.strip("\r\n")
        if not rec:
            continue
        h, short, subject, author, date, refs, body = (rec.split(SEP, 6) + [""] * 7)[:7]
        full_msg = f"{subject}\n{body}"
        if not any(rx.search(full_msg) for _, rx in patterns):
            continue
        seen_hashes.add(h)
        commits.append({
            "hash": h, "short": short, "subject": subject, "author": author, "date": date,
            "refs": [r.strip() for r in refs.split(",") if r.strip()],
        })
        if len(commits) >= limit:
            break

    # 2. Sumar hashes de commits explícitamente registrados en los logs de la tarea
    extra_refs: list[str] = []
    for lg in logs:
        c_list = (lg.get("data") or {}).get("commits")
        if isinstance(c_list, list):
            for h in c_list:
                hs = str(h).strip()
                if hs and re.fullmatch(r"[0-9a-fA-F]{6,40}", hs):
                    extra_refs.append(hs)
    for ref_hash in extra_refs:
        if len(commits) >= limit:
            break
        rec = _git(p["path"], "show", "-s", f"--pretty=format:%H{SEP}%h{SEP}%s{SEP}%an{SEP}%aI{SEP}%D", ref_hash).strip()
        if not rec or SEP not in rec:
            continue
        h, short, subject, author, date, refs = (rec.split(SEP, 5) + [""] * 6)[:6]
        if h in seen_hashes:
            continue
        seen_hashes.add(h)
        commits.append({
            "hash": h, "short": short, "subject": subject, "author": author, "date": date,
            "refs": [r.strip() for r in refs.split(",") if r.strip()],
        })

    commits.sort(key=lambda c: c.get("date") or "", reverse=True)

    # 3. Extraer lista deduplicada de archivos modificados por estos commits
    commit_files: list[str] = []
    if commits:
        hashes = [c["hash"] for c in commits[:limit]]
        raw_files = _git(p["path"], "show", "--no-commit-id", "--name-only", "--pretty=format:", *hashes)
        seen_f: set[str] = set()
        for ln in raw_files.splitlines():
            f = ln.strip()
            if f and f not in seen_f:
                seen_f.add(f)
                commit_files.append(f)

    return {"task_id": task_id, "code": code or None, "is_git": True, "commits": commits, "files": commit_files}


@router.post("/tasks/{task_id}/logs", status_code=201)
def create_log(task_id: int, body: LogIn):
    with get_conn() as conn:
        t = get_task_or_404(conn, task_id)
        log = add_log(conn, project_id=t["project_id"], task_id=task_id, **body.model_dump())
        conn.execute("UPDATE tasks SET updated_at=? WHERE id=?", (now(), task_id))
    publish("log.created", log)
    return log


@router.post("/tasks/{task_id}/tests", status_code=201)
def create_test_run(task_id: int, body: TestRunIn):
    from .actions import notify_if_closed
    with get_conn() as conn:
        t = get_task_or_404(conn, task_id)
        cur = conn.execute(
            "INSERT INTO test_runs(task_id,suite,command,status,passed,failed,skipped,duration_ms,output,agent,"
            "created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            (task_id, body.suite, body.command, body.status, body.passed, body.failed, body.skipped,
             body.duration_ms, body.output[-20000:], body.agent, now()))
        run = row(conn.execute("SELECT * FROM test_runs WHERE id=?", (cur.lastrowid,)).fetchone())
        assert run is not None
        add_log(conn, project_id=t["project_id"], task_id=task_id, kind="test", agent=body.agent,
                level="success" if body.status == "passed" else ("warn" if body.status == "skipped" else "error"),
                message=f"Tests {body.suite or ''} {body.status}: {body.passed}✓ {body.failed}✗ {body.skipped}⊘".strip(),
                data={"test_run_id": run["id"], "command": body.command})
        if t["status"] in ("in_progress", "pending", "planning"):
            _patch(conn, task_id, {"status": "testing"}, agent=body.agent)
        root = get_task_or_404(conn, t["parent_id"]) if t["parent_id"] else get_task_or_404(conn, task_id)
        _qa_artifact(conn, root, body.agent)
    publish("test.created", run)
    if body.status in ("failed", "error"):
        n_txt = f"Fallan {body.failed} tests" if body.failed else "Fallan los tests"
        suite = f" — {body.suite}" if body.suite else ""
        notify_if_closed("tests", n_txt, f"{root['code'] or '#' + str(root['id'])} · {root['title']}{suite}")
    return run


@router.get("/logs")
def recent_activity(project_id: Optional[str] = None, kind: Optional[str] = None, limit: int = Query(100, le=1000)):
    where, args = [], []
    if project_id:
        where.append("l.project_id=?"); args.append(project_id)
    if kind:
        where.append("l.kind=?"); args.append(kind)
    sql = ("SELECT l.*, t.code task_code, t.title task_title FROM task_logs l LEFT JOIN tasks t ON t.id=l.task_id"
           + (" WHERE " + " AND ".join(where) if where else "") + " ORDER BY l.created_at DESC, l.id DESC LIMIT ?")
    with get_conn() as conn:
        return rows(conn.execute(sql, (*args, limit)))


@router.get("/stats")
def stats():
    with get_conn() as conn:
        by_status = {r["status"]: r["n"] for r in conn.execute(
            "SELECT status, COUNT(*) n FROM tasks WHERE parent_id IS NULL AND deleted_at IS NULL GROUP BY status")}
        by_agent = {r["agent"] or "—": r["n"] for r in conn.execute(
            "SELECT agent, COUNT(*) n FROM tasks WHERE status NOT IN ('done') AND parent_id IS NOT NULL AND deleted_at IS NULL "
            "GROUP BY agent ORDER BY n DESC")}
        tests = row(conn.execute("SELECT COUNT(*) runs, SUM(status='passed') passed, SUM(status!='passed') failed "
                                 "FROM test_runs").fetchone())
        return {"tasks_by_status": by_status, "open_subtasks_by_agent": by_agent, "tests": tests,
                "projects": conn.execute("SELECT COUNT(*) FROM projects").fetchone()[0]}
