"""Importa un TEAM_WORKFLOW.md heredado a la base de datos (idempotente).

- `### 🔴 `[NW-001]` Título` → tarea raíz (código, prioridad, objetivo).
- `### Fase 1 — ...` sin código → tarea raíz sin código.
- `- [x] **[Subtarea NW-001.1 — Antigravity]** ...` → subtarea (estado, agente).
- Tabla «Historial de Handoffs» → logs `handoff` enlazados a la tarea por código.
"""
import re
from datetime import datetime
from pathlib import Path

from ..db import now
from ..routers.tasks import add_log, insert_task

TASK_HEADING = re.compile(r"^###\s+(?:(?P<emoji>\S+)\s+)?`\[(?P<code>[A-Z][A-Z0-9]*-[\w.]+)\]`\s*(?P<title>.+?)\s*$")
PLAIN_HEADING = re.compile(r"^###\s+(?P<title>.+?)\s*$")
CHECKBOX = re.compile(r"^- \[(?P<mark>[ xX\-])\]\s*(?P<rest>.+)$")
SUB_LABEL = re.compile(r"^\*\*\[(?:Subtarea\s+)?(?P<code>[A-Z][A-Z0-9-]*[\w.]*)(?:\s*[—–-]\s*(?P<agent>[^\]]+))?\]\*\*\s*(?P<text>.*)$")
PRIORITY = re.compile(r"\*\*Prioridad:\*\*\s*([A-Za-zÁÉÍÓÚáéíóú]+)")
OBJECTIVE = re.compile(r"^- \*\*Objetivo:\*\*\s*(.+)$")
AGENTS = {"antigravity": "Antigravity", "claude code": "Claude Code", "claude": "Claude Code",
          "opencode": "OpenCode", "agy": "Antigravity"}
PRIO_MAP = {"crítica": "critical", "critica": "critical", "alta": "high", "media": "medium", "baja": "low"}
EMOJI_PRIO = {"🔴": "high", "🟠": "medium", "🟡": "low", "🟣": "high", "🛡️": "critical", "🚀": "medium"}
def _prefixes() -> dict[str, str]:
    """Prefijo de código → proyecto (p. ej. {"WEB": "mi-web"}), configurable en config.json: workflow_prefixes."""
    from .. import settings
    return {str(k).upper(): v for k, v in (settings.load().get("workflow_prefixes") or {}).items()}


def _clean(text: str) -> str:
    text = re.sub(r"\[([^\]]+)\]\(file://[^)]+\)", r"\1", text)
    return re.sub(r"\s+", " ", text.replace("**", "")).strip()


def _agent(raw: str | None) -> str:
    if not raw:
        return ""
    r = raw.strip().strip("`*").lower()
    for k, v in AGENTS.items():
        if k in r:
            return v
    return raw.strip()


def _status(mark: str) -> tuple[str, list[str]]:
    if mark in "xX":
        return "done", []
    if mark == "-":
        return "pending", ["blocked"]
    return "pending", []


def parse(text: str) -> tuple[list[dict], list[dict]]:
    lines = text.splitlines()
    tasks: list[dict] = []
    handoffs: list[dict] = []
    in_queue = in_handoffs = False
    header: list[str] = []
    current: dict | None = None
    current_sub: dict | None = None
    for line in lines:
        if line.startswith("## "):
            in_queue = "Cola de Tareas" in line or "Tareas Activas" in line
            current = current_sub = None
            in_handoffs = "Historial" in line or "Handoff Log" in line
            if in_handoffs:
                in_queue = False
            continue
        if in_handoffs and line.startswith("|") and "---" not in line:
            cells = [c.strip().strip("`*\"").strip() for c in line.strip().strip("|").split("|")]
            if not re.match(r"\d{4}-\d{2}-\d{2}", cells[0]):
                header = [c.lower() for c in cells]
                continue
            h = dict(zip(header, cells))
            pick = lambda *keys: next((v for k, v in h.items() if any(x in k for x in keys)), "")  # noqa: E731
            src, dst = pick("de agente"), pick("para agente")
            if not src and (route := pick("origen")):
                src, _, dst = route.partition("->")
            handoffs.append({"date": cells[0], "task": pick("tarea"), "from": _agent(src), "to": _agent(dst),
                             "state": pick("estado"), "files": pick("archivos"),
                             "notes": pick("notas", "mensaje", "resumen")})
            continue
        if not in_queue:
            continue
        m = TASK_HEADING.match(line)
        if m or (line.startswith("### ") and PLAIN_HEADING.match(line)):
            if m:
                current = {"code": m["code"], "title": _clean(m["title"]),
                           "priority": EMOJI_PRIO.get(m["emoji"] or "", "medium"), "description": "",
                           "subtasks": []}
            else:
                current = {"code": None, "title": _clean(PLAIN_HEADING.match(line)["title"]),
                           "priority": "medium", "description": "", "subtasks": []}
            tasks.append(current)
            current_sub = None
            continue
        if current is None:
            continue
        if (o := OBJECTIVE.match(line)):
            current["description"] = _clean(o[1])
            continue
        if (p := PRIORITY.search(line)):
            current["priority"] = PRIO_MAP.get(p[1].lower(), current["priority"])
        if (c := CHECKBOX.match(line)):
            status, tags = _status(c["mark"])
            rest = c["rest"]
            s = SUB_LABEL.match(rest)
            if s:
                title = _clean(s["text"]) or s["code"]
                sub = {"code": s["code"], "agent": _agent(s["agent"]), "title": title[:300],
                       "description": title if len(title) > 300 else "", "status": status, "tags": tags}
            else:
                title = _clean(rest)
                sub = {"code": None, "agent": "", "title": title[:300],
                       "description": title if len(title) > 300 else "", "status": status, "tags": tags}
            current["subtasks"].append(sub)
            current_sub = sub
            continue
        if current_sub is not None and line.startswith("  ") and line.strip():
            current_sub["description"] = (current_sub["description"] + "\n" + _clean(line.strip("- "))).strip()
    return tasks, handoffs


def _rollup(subs: list[dict]) -> str:
    if not subs:
        return "pending"
    done = sum(s["status"] == "done" for s in subs)
    if done == len(subs):
        return "done"
    return "in_progress" if done else "pending"


def import_file(conn, default_project: str, path: Path, include_handoffs: bool = True) -> dict:
    tasks, handoffs = parse(path.read_text(encoding="utf-8"))
    known_projects = {r[0] for r in conn.execute("SELECT id FROM projects")}
    created = updated = subs_n = 0
    code_index: dict[str, tuple[str, int]] = {}
    source = f"import:{default_project}:{path.name}"
    for pos, t in enumerate(tasks):
        prefix = (t["code"] or "").split("-")[0]
        project = _prefixes().get(prefix, default_project)
        if project not in known_projects:
            project = default_project
        status = _rollup(t["subtasks"])
        pending_agents = [s["agent"] for s in t["subtasks"] if s["status"] != "done" and s["agent"]]
        tags = ["importado"] + (["blocked"] if any("blocked" in s["tags"] for s in t["subtasks"]) else [])
        data = {"project_id": project, "code": t["code"], "title": t["title"], "description": t["description"],
                "status": status, "priority": t["priority"], "agent": pending_agents[0] if pending_agents else "",
                "tags": tags, "position": pos}
        if t["code"]:
            existing = conn.execute("SELECT id FROM tasks WHERE project_id=? AND code=?",
                                    (project, t["code"])).fetchone()
        else:
            existing = conn.execute("SELECT id FROM tasks WHERE project_id=? AND title=? AND parent_id IS NULL",
                                    (project, t["title"])).fetchone()
        if existing:
            tid = existing[0]
            conn.execute("UPDATE tasks SET title=?, description=?, status=?, priority=?, agent=?, updated_at=?,"
                         " completed_at=CASE WHEN ?='done' THEN COALESCE(completed_at, ?) ELSE NULL END WHERE id=?",
                         (data["title"], data["description"], status, data["priority"], data["agent"], now(),
                          status, now(), tid))
            conn.execute("DELETE FROM tasks WHERE parent_id=? AND tags LIKE '%importado%'", (tid,))
            updated += 1
        else:
            tid = insert_task(conn, data)["id"]
            created += 1
        if t["code"]:
            code_index[t["code"]] = (project, tid)
        for i, s in enumerate(t["subtasks"]):
            sub = insert_task(conn, {"project_id": project, "parent_id": tid, "code": None,
                                     "title": (f"{s['code']} · " if s["code"] else "") + s["title"],
                                     "description": s["description"], "status": s["status"],
                                     "priority": t["priority"], "agent": s["agent"],
                                     "tags": ["importado", *s["tags"]], "position": i})
            subs_n += 1
            if s["code"]:
                code_index.setdefault(s["code"], (project, sub["id"]))
    handoffs_n = 0
    if include_handoffs:
        conn.execute("DELETE FROM task_logs WHERE source=?", (source,))
        for h in handoffs:
            key = h["task"].split(" ")[0].strip("[]`")
            project, tid = code_index.get(key) or code_index.get(key.split(".")[0]) or (default_project, None)
            try:
                ts = datetime.strptime(h["date"][:16], "%Y-%m-%d %H:%M").isoformat()
            except ValueError:
                ts = now()
            add_log(conn, project_id=project, task_id=tid, kind="handoff", agent=h["from"], source=source,
                    message=f"{h['from']} → {h['to']}: {_clean(h['notes'])[:1000]}",
                    data={"task": h["task"], "files": h["files"], "sync_state": h["state"], "to": h["to"]},
                    created_at=ts)
            handoffs_n += 1
    # Fechas reales a partir del historial de relevos (si no, quedarían con la fecha de la importación).
    for _project, tid in set(code_index.values()):
        first, last = conn.execute(
            "SELECT MIN(created_at), MAX(created_at) FROM task_logs WHERE source=? AND (task_id=? OR task_id IN"
            " (SELECT id FROM tasks WHERE parent_id=?))", (source, tid, tid)).fetchone()
        if first:
            conn.execute("UPDATE tasks SET created_at=?, completed_at=CASE WHEN status='done' THEN ? END"
                         " WHERE id=? OR parent_id=?", (first, last, tid, tid))
    return {"file": str(path), "tasks_created": created, "tasks_updated": updated, "subtasks": subs_n,
            "handoffs": handoffs_n}
