"""Inventario de skills: globales, overrides por proyecto y skills del sistema."""
import json
import re
from pathlib import Path

import yaml
from fastapi import APIRouter, HTTPException

from ..config import ORCH_ROOT, PROJECTS_DIR, SKILLS_DIR, SYSTEM_SKILL_DIRS

router = APIRouter(prefix="/api/skills", tags=["skills"])

FRONTMATTER = re.compile(r"^---\s*\n(.*?)\n---\s*\n?", re.S)
TRIGGER_PATTERNS = [
    re.compile(r"(?:Triggers?(?: on| when)?|Use (?:this skill )?(?:when|whenever|for)|Use it when|Usar cuando|Úsala cuando|Se activa cuando)\s*[:\-—]?\s*(.+?)(?:\.\s|$)", re.I),
]


def _sources() -> list[tuple[str, str | None, Path]]:
    srcs: list[tuple[str, str | None, Path]] = [("global", None, SKILLS_DIR)]
    for pdir in sorted(PROJECTS_DIR.glob("*/skills")):
        srcs.append(("project", pdir.parent.name, pdir))
    for name, path in SYSTEM_SKILL_DIRS.items():
        srcs.append((f"system:{name}", None, path))
    return srcs


def _parse(skill_md: Path) -> dict:
    text = skill_md.read_text(encoding="utf-8", errors="replace")
    meta, body = {}, text
    m = FRONTMATTER.match(text)
    if m:
        try:
            meta = yaml.safe_load(m.group(1)) or {}
        except yaml.YAMLError:
            meta = {}
        body = text[m.end():]
    description = str(meta.get("description", "")).strip()
    triggers = meta.get("triggers") or meta.get("when_to_use") or []
    if isinstance(triggers, str):
        triggers = [triggers]
    if not triggers:
        for pat in TRIGGER_PATTERNS:
            triggers += [t.strip() for t in pat.findall(description)]
    return {"meta": meta, "body": body, "description": description, "triggers": triggers[:8]}


def _scan() -> list[dict]:
    out, seen = [], set()
    for kind, project, base in _sources():
        if not base.is_dir():
            continue
        for skill_md in sorted(base.rglob("SKILL.md")):
            if any(part in {"node_modules", ".git"} for part in skill_md.parts):
                continue
            parsed = _parse(skill_md)
            name = str(parsed["meta"].get("name") or skill_md.parent.name)
            sid = f"{kind}{':' + project if project else ''}:{skill_md.parent.relative_to(base)}"
            if sid in seen:
                continue
            seen.add(sid)
            files = [f.relative_to(skill_md.parent).as_posix() for f in sorted(skill_md.parent.rglob("*"))
                     if f.is_file() and f.name != ".DS_Store"]
            out.append({
                "id": sid, "name": name, "source": kind, "project_id": project,
                "path": str(skill_md.parent), "description": parsed["description"],
                "triggers": parsed["triggers"], "files": files,
                "editable": str(skill_md).startswith(str(ORCH_ROOT)),
                "doc_path": skill_md.relative_to(ORCH_ROOT).as_posix() if str(skill_md).startswith(str(ORCH_ROOT)) else None,
            })
    lock_file = SKILLS_DIR / "skills-lock.json"
    lock = json.loads(lock_file.read_text()).get("skills", {}) if lock_file.exists() else {}
    for s in out:
        s["origin"] = lock.get(s["name"], {}).get("source", "local")
    return out


@router.get("")
def list_skills(source: str | None = None, q: str | None = None):
    skills = _scan()
    if source:
        skills = [s for s in skills if s["source"].startswith(source)]
    if q:
        ql = q.lower()
        skills = [s for s in skills if ql in s["name"].lower() or ql in s["description"].lower()]
    return skills


@router.get("/detail")
def skill_detail(id: str):
    for s in _scan():
        if s["id"] == id:
            parsed = _parse(Path(s["path"]) / "SKILL.md")
            return {**s, "frontmatter": parsed["meta"], "content": parsed["body"]}
    raise HTTPException(404, "Skill no encontrada")
