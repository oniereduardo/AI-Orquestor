"""Acciones nativas del panel: relevos, mapa del proyecto, reporte mensual, avisos y pruebas."""
import json
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException

from ..config import APP_ROOT, ORCH_ROOT, PROJECTS_DIR
from ..db import get_conn, now, row, rows
from ..events import publish
from ..schemas import ClaimIn, HandoffIn, MonthlyReportIn, NotifyIn, ProjectMapIn
from ..services import project_map
from .projects import get_project_or_404
from .tasks import _patch, add_log, get_task_or_404, insert_task

router = APIRouter(prefix="/api/actions", tags=["actions"])

CATALOG = [
    {"id": "workflow-status", "method": "GET",
     "description": "Estado del orquestador: tareas activas por proyecto y agente."},
    {"id": "claim", "method": "POST",
     "description": "Un agente toma una tarea (pasa a in_progress)."},
    {"id": "handoff", "method": "POST",
     "description": "Relevo entre agentes con resumen y archivos modificados."},
    {"id": "project-map", "method": "POST",
     "description": "Regenera el mapa estructural del proyecto."},
    {"id": "monthly-report", "method": "POST",
     "description": "Reúne tareas cerradas y commits del mes como materia prima del reporte."},
    {"id": "notify", "method": "POST",
     "description": "Notificación nativa del sistema operativo (macOS, Linux o Windows)."},
]


def notify_desktop(title: str, message: str) -> bool:
    """Aviso nativo del sistema: macOS (osascript), Linux (notify-send) o Windows (PowerShell). Nunca falla."""
    import platform
    import shutil
    clean = lambda x: x.replace("\\", " ").replace('"', "'").replace("\n", " ").replace("\r", " ")[:200]  # noqa: E731
    title, message = clean(title), clean(message)
    system = platform.system()
    try:
        if system == "Darwin" and shutil.which("osascript"):
            cmd = ["osascript", "-e", f'display notification "{message}" with title "{title}" subtitle "Spec2Ship AI Assistant" sound name "Glass"']
        elif system == "Linux" and shutil.which("notify-send"):
            cmd = ["notify-send", "--app-name=Spec2Ship AI Assistant", title, message]
        elif system == "Windows" and shutil.which("powershell"):
            esc = lambda x: x.replace("'", "''")  # noqa: E731
            cmd = ["powershell", "-NoProfile", "-Command",
                   "Add-Type -AssemblyName System.Windows.Forms; $n = New-Object System.Windows.Forms.NotifyIcon; "
                   "$n.Icon = [System.Drawing.SystemIcons]::Information; $n.Visible = $true; "
                   f"$n.ShowBalloonTip(5000, '{esc(title)}', '{esc(message)}', 'Info'); Start-Sleep -Seconds 6; $n.Dispose()"]
        else:
            return False
        subprocess.run(cmd, timeout=10, capture_output=True)
        return True
    except (OSError, subprocess.SubprocessError):
        return False


_notify = notify_desktop


def notify_if_closed(kind: str, title: str, message: str) -> bool:
    """Envía un aviso de macOS si los avisos están activos para `kind` y no hay ningún panel conectado por SSE."""
    from .. import events, settings
    if events.has_subscribers():
        return False
    cfg = settings.load().get("notifications") or {}
    if not cfg.get("enabled") or not cfg.get(kind):
        return False
    _notify(title, message)
    return True


@router.get("")
def catalog():
    return CATALOG


@router.get("/workflow-status")
def workflow_status():
    with get_conn() as conn:
        active = rows(conn.execute(
            "SELECT t.*, p.name project_name FROM tasks t JOIN projects p ON p.id=t.project_id"
            " WHERE t.parent_id IS NULL AND t.deleted_at IS NULL AND t.status IN ('planning','in_progress','testing')"
            " ORDER BY t.updated_at DESC"))
        open_subs = rows(conn.execute(
            "SELECT t.id, t.parent_id, t.project_id, t.title, t.agent, t.status FROM tasks t"
            " WHERE t.parent_id IS NOT NULL AND t.deleted_at IS NULL AND t.status!='done' AND t.parent_id IN"
            " (SELECT id FROM tasks WHERE deleted_at IS NULL AND status IN ('planning','in_progress','testing'))"))
        last_handoff = row(conn.execute(
            "SELECT l.*, t.code task_code, t.title task_title FROM task_logs l LEFT JOIN tasks t ON t.id=l.task_id"
            " WHERE l.kind='handoff' ORDER BY l.created_at DESC, l.id DESC LIMIT 1").fetchone())
    by_agent = defaultdict(list)
    for s in open_subs:
        by_agent[s["agent"] or "sin asignar"].append(s)
    return {"active_tasks": active, "open_subtasks_by_agent": by_agent, "last_handoff": last_handoff,
            "active_agent": (last_handoff or {}).get("data", {}).get("to") if last_handoff else None}


@router.post("/claim")
def claim(body: ClaimIn):
    with get_conn() as conn:
        t = get_task_or_404(conn, body.task_id)
        if t.get("review_state") == "pending_review":
            raise HTTPException(409, "El plan espera la aprobación del usuario. Revisa `orch inbox` y espera el visto bueno.")
        if t.get("review_state") == "changes_requested":
            raise HTTPException(409, "El usuario pidió cambios en el plan: léelos con `orch inbox`, actualiza el plan con `orch plan` y espera la aprobación.")
        changes = {"agent": body.agent}
        if t["status"] in ("pending", "planning"):
            changes["status"] = "in_progress"
        t = _patch(conn, body.task_id, changes, agent=body.agent)
        add_log(conn, project_id=t["project_id"], task_id=t["id"], kind="handoff", agent=body.agent,
                message=f"{body.agent} toma la tarea", data={"to": body.agent, "action": "claim"})
    publish("task.updated", t)
    return t


@router.post("/handoff")
def handoff(body: HandoffIn):
    from .. import settings
    if body.to_agent in settings.load().get("disabled_agents", []):
        raise HTTPException(409, f"{body.to_agent} está deshabilitado: no se le pueden asignar relevos (Agentes → activar).")
    with get_conn() as conn:
        t = get_task_or_404(conn, body.task_id)
        changes: dict[str, Any] = {"agent": body.to_agent}
        if body.status:
            changes["status"] = body.status
        if body.files:
            changes["files"] = sorted(set(t["files"]) | set(body.files))
        t = _patch(conn, body.task_id, changes, agent=body.from_agent)
        log = add_log(conn, project_id=t["project_id"], task_id=t["id"], kind="handoff", agent=body.from_agent,
                      message=f"{body.from_agent} → {body.to_agent}: {body.summary}",
                      data={"from": body.from_agent, "to": body.to_agent, "files": body.files})
    if body.notify:
        notify_desktop(f"Relevo → {body.to_agent}", f"{t['code'] or t['title']}: {body.summary}")
    from ..services import notifications as _notif
    _notif.create(
        f"Relevo a {body.to_agent}",
        f"{t['code'] or t['title']}: {body.summary}",
        kind="handoff",
        agent=body.from_agent,
        project_id=t["project_id"],
        task_id=t["id"],
        link=f"tasks:{t['id']}",
        level="info",
    )
    publish("handoff", log)
    publish("task.updated", t)
    return {"task": t, "log": log}


@router.post("/project-map")
def regenerate_project_map(body: ProjectMapIn):
    with get_conn() as conn:
        p = get_project_or_404(conn, body.project_id)
    root = Path(p["path"])
    if not root.exists():
        raise HTTPException(404, f"No existe la ruta {root}")
    # `orch` añade el token y la cabecera de cliente; un curl sin ellos sería rechazado.
    orch = str(ORCH_ROOT / "bin" / "orch").replace(str(Path.home()), "~", 1)
    hint = f"`{orch} -p {p['id']} map`"
    content = project_map.generate_tree(root, hint, p.get("analyzer") or "auto")
    out = PROJECTS_DIR / p["id"] / "context" / "PROJECT_MAP.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(content, encoding="utf-8")
    written = [str(out)]
    if body.write_to_repo:
        (root / "PROJECT_MAP.md").write_text(content, encoding="utf-8")
        written.append(str(root / "PROJECT_MAP.md"))
    publish("doc.updated", {"path": out.relative_to(ORCH_ROOT).as_posix()})
    from .artifacts import upsert
    art = upsert(p["id"], "project-map.md", f"PROJECT_MAP · {p['name']}", "map",
                 content.replace("# 🗺️ Project Global Map & Context", f"# PROJECT_MAP · {p['name']}", 1), author="project-map")
    return {"written": written, "lines": content.count("\n"), "artifact": art["path"]}


@router.post("/monthly-report")
def monthly_report(body: MonthlyReportIn):
    """Materia prima del reporte: tareas cerradas en el mes + commits (sin merges) de cada repo.
    La redacción final (pasado, sin códigos, horas) la hace el agente siguiendo core-rules."""
    start = f"{body.month}-01"
    y, m = map(int, body.month.split("-"))
    end = f"{y + (m == 12)}-{(m % 12) + 1:02d}-01"
    with get_conn() as conn:
        projects = rows(conn.execute("SELECT * FROM projects" + (
            f" WHERE id IN ({','.join('?' * len(body.project_ids))})" if body.project_ids else ""),
            body.project_ids))
        out: list[dict[str, Any]] = []
        for p in projects:
            done = rows(conn.execute(
                "SELECT id, code, title, description, estimated_hours, completed_at FROM tasks WHERE project_id=? AND parent_id IS NULL"
                " AND deleted_at IS NULL AND status='done' AND completed_at>=? AND completed_at<? ORDER BY completed_at", (p["id"], start, end)))
            commits = []
            if (Path(p["path"]) / ".git").exists():
                proc = subprocess.run(["git", "-C", p["path"], "log", "--no-merges", f"--since={start}",
                                       f"--until={end}", "--pretty=format:%ad\t%s", "--date=short"],
                                      capture_output=True, text=True, timeout=20)
                commits = [dict(zip(("date", "subject"), line.split("\t", 1)))
                           for line in proc.stdout.splitlines() if "\t" in line]
            est_hours = round(sum(float(t.get("estimated_hours") or 0) for t in done), 1)
            out.append({"project_id": p["id"], "project": p["name"], "tasks_done": done, "commits": commits,
                        "active_days": len({c["date"] for c in commits}), "suggested_hours": est_hours})
    out_file = PROJECTS_DIR / f"report-{body.month}.json"
    out_file.write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
    art = _monthly_artifact(body.month, out)
    return {"month": body.month, "projects": out, "saved_to": str(out_file), "artifact": art["path"],
            "note": "Horas calculadas a partir del tiempo estimado de cada tarea completada."}


def _report_cfg() -> dict:
    from .. import settings as _st
    return {**_st.DEFAULTS["report"], **(_st.load().get("report") or {})}


MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]


def _monthly_artifact(month: str, data: list[dict]) -> dict:
    """Materia prima del reporte mensual como artefacto general (la redacción final la hace el agente)."""
    from .artifacts import upsert
    y, m = month.split("-")
    rc = _report_cfg()
    is_en = rc.get("language") == "en"
    label = f"{MONTHS_EN[int(m) - 1]} {y}" if is_en else f"{MESES[int(m) - 1]} {y}"
    raw_title = (rc.get("title") or "").strip()
    if is_en and (not raw_title or raw_title.lower().startswith("reporte mensual")):
        raw_title = re.sub(r"(?i)^reporte mensual", "Monthly report", raw_title) if raw_title else "Monthly report · {mes}"
    elif not is_en and (not raw_title or raw_title.lower().startswith("monthly report")):
        raw_title = re.sub(r"(?i)^monthly report", "Reporte mensual", raw_title) if raw_title else "Reporte mensual · {mes}"
    title = re.sub(r"(?i)\{mes\}", label, raw_title)
    total_hours = round(sum(float(p.get("suggested_hours") or 0) for p in data), 1)
    if is_en:
        lines = [f"# {title}", "",
                 "> [!NOTE]", "> Raw material generated from Actions: completed tasks and commits of the month per project. "
                 f"Estimated total from completed tasks: {total_hours:g} h.", "",
                 "## Summary", "", "| Project | Completed tasks | Commits | Active days | Estimated hours |",
                 "| --- | --- | --- | --- | --- |"]
    else:
        lines = [f"# {title}", "",
                 "> [!NOTE]", "> Materia prima generada desde Acciones: tareas cerradas y commits del mes por proyecto. "
                 f"Total estimado según las tareas completadas: {total_hours:g} h.", "",
                 "## Resumen", "", "| Proyecto | Tareas cerradas | Commits | Días con actividad | Horas estimadas |",
                 "| --- | --- | --- | --- | --- |"]
    for p in data:
        lines.append(f"| {p['project']} | {len(p['tasks_done'])} | {len(p['commits'])} | {p['active_days']} | {p['suggested_hours']:g} h |")
    for p in data:
        if not (p["tasks_done"] or p["commits"]):
            continue
        lines += ["", f"## {p['project']}", ""]
        if p["tasks_done"]:
            lines += ["### Completed tasks" if is_en else "### Tareas cerradas", ""] + [f"- {t['title']}" for t in p["tasks_done"]] + [""]
        if p["commits"]:
            lines += ["### Commits", ""] + [f"- {c['date']} · {c['subject']}" for c in p["commits"][:80]]
    return upsert("general", f"reporte-mensual-{month}.md", title, "monthly", "\n".join(lines) + "\n",
                  author="monthly-report", tags=["reporte", month])


EXAMPLES = [
    ("planning", "medium", "Plan de ejemplo: revisar reglas del proyecto antes de empezar",
     ["Leer core-rules y PROJECT_MAP", "Proponer plan técnico"], 0),
    ("in_progress", "high", "Ejemplo: implementar un caso de uso con sus tests",
     ["Lógica del caso de uso", "Acceso a datos", "Tests unitarios"], 1),
    ("testing", "medium", "Ejemplo: QA de la funcionalidad y análisis estático",
     ["Linter y análisis estático sin errores", "Revisión visual en claro y oscuro"], 2),
    ("done", "low", "Ejemplo: tarea cerrada tras QA", ["Commit y relevo"], 1),
]


@router.post("/seed-examples")
def seed_examples(body: dict | None = None):
    """Crea 4 tareas de ejemplo (etiqueta «ejemplo») para ver el tablero en marcha. Se quitan con DELETE."""
    with get_conn() as conn:
        pid = (body or {}).get("project_id")
        if not pid:
            first = conn.execute("SELECT id FROM projects ORDER BY name LIMIT 1").fetchone()
            if not first:
                raise HTTPException(400, "Registra antes un proyecto")
            pid = first[0]
        get_project_or_404(conn, pid)
        from .. import settings as _st
        names = [a["name"] for a in _st.load().get("agents", [])] or ["Agente"]
        created = []
        for i, (status, prio, title, subs, done) in enumerate(EXAMPLES):
            t = insert_task(conn, {"project_id": pid, "code": None, "title": title, "status": status, "priority": prio,
                                   "agent": names[0], "tags": ["ejemplo"], "position": i,
                                   "description": "Tarea de ejemplo creada desde el panel. Bórrala con DELETE /api/actions/seed-examples."})
            for j, s in enumerate(subs):
                insert_task(conn, {"project_id": pid, "parent_id": t["id"], "title": s, "position": j, "tags": ["ejemplo"],
                                   "status": "done" if j < done or status == "done" else "pending", "priority": prio,
                                   "agent": names[-1] if j == len(subs) - 1 else names[0]})
            add_log(conn, project_id=pid, task_id=t["id"], kind="status", agent=names[0], message="Tarea de ejemplo creada")
            created.append(t["id"])
    publish("task.created", {"project_id": pid, "bulk": True})
    return {"created": created, "project_id": pid}


@router.delete("/seed-examples")
def remove_examples():
    with get_conn() as conn:
        n = conn.execute("DELETE FROM tasks WHERE parent_id IS NULL AND tags LIKE '%\"ejemplo\"%'").rowcount
    publish("task.deleted", {"bulk": True})
    return {"deleted": n}


@router.post("/notify")
def notify(body: NotifyIn):
    notify_desktop(body.title, body.message)
    if body.store:
        from ..services import notifications as _notif
        _notif.create(body.title, body.message, kind="system", level="info")
    return {"sent": True, "at": now()}


@router.post("/selftest")
def selftest():
    """Ejecuta bin/orch-test: pytest sobre un ORCH_ROOT temporal + pruebas del frontend. No toca los datos reales."""
    import re
    import time
    script = APP_ROOT / "bin" / "orch-test"
    t0 = time.monotonic()
    try:
        p = subprocess.run([str(script)], capture_output=True, text=True, timeout=600)
    except subprocess.TimeoutExpired:
        raise HTTPException(504, "Las pruebas tardaron más de 10 minutos")
    out = (p.stdout + p.stderr).strip()
    back = re.search(r"(\d+) passed(?:, (\d+) failed)?|(\d+) failed(?:, (\d+) passed)?", out)
    front_pass = re.search(r"ℹ pass (\d+)", out)
    front_fail = re.search(r"ℹ fail (\d+)", out)
    passed = int(back.group(1) or back.group(4) or 0) if back else 0
    failed = int(back.group(2) or back.group(3) or 0) if back else 0
    result = {"ok": p.returncode == 0, "duration_ms": round((time.monotonic() - t0) * 1000),
              "backend": {"passed": passed, "failed": failed},
              "frontend": {"passed": int(front_pass.group(1)) if front_pass else 0, "failed": int(front_fail.group(1)) if front_fail else 0},
              "output": out[-8000:]}
    publish("selftest.finished", {k: result[k] for k in ("ok", "backend", "frontend")})
    return result
