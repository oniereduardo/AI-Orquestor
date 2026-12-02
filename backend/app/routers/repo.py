"""Repositorio de cada proyecto: estado de git local y, si hay token, merge requests y pipelines de GitLab.

El token de GitLab vive en config.json (600) y solo se envía al host configurado en `gitlab_url`.
"""
import json
import re
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, HTTPException

from .. import settings
from ..services import secrets
from ..db import get_conn
from ..events import publish
from .projects import get_project_or_404

router = APIRouter(prefix="/api/repo", tags=["repo"])
SEP = "\x1f"
_cache: dict[str, tuple[float, dict]] = {}


def _git(path: str, *args: str, timeout: int = 15) -> str:
    try:
        p = subprocess.run(["git", "-C", path, *args], capture_output=True, text=True, timeout=timeout)
    except (subprocess.TimeoutExpired, OSError):
        return ""
    return p.stdout if p.returncode == 0 else ""


def _project_path(project_id: str) -> str:
    with get_conn() as conn:
        p = get_project_or_404(conn, project_id)
    if not (Path(p["path"]) / ".git").exists():
        raise HTTPException(404, f"{p['name']} no es un repositorio git")
    return p["path"]


def parse_remote(url: str) -> tuple[str, str] | None:
    """('gitlab.host', 'grupo/sub/proyecto') desde una URL https o ssh."""
    m = re.match(r"^(?:https?://(?:[^@/]+@)?([^/:]+)(?::\d+)?/|(?:ssh://)?git@([^:/]+)[:/])(.+?)(?:\.git)?/?$", url.strip())
    if not m:
        return None
    return (m.group(1) or m.group(2)), m.group(3)


def _remotes(path: str) -> list[dict]:
    seen, out = set(), []
    for line in _git(path, "remote", "-v").splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[0] not in seen:
            seen.add(parts[0])
            parsed = parse_remote(parts[1])
            out.append({"name": parts[0], "url": re.sub(r"//[^@/]+@", "//", parts[1]),
                        "host": parsed[0] if parsed else None, "path": parsed[1] if parsed else None})
    out.sort(key=lambda r: r["name"] != "origin")
    return out


def _task_codes(project_id: str) -> dict[str, int]:
    """Mapa {código: id} de las tareas del proyecto (prioriza tareas raíz)."""
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, code FROM tasks WHERE project_id=? AND deleted_at IS NULL AND code IS NOT NULL AND code!='' "
            "ORDER BY parent_id IS NOT NULL, id", (project_id,)
        ).fetchall()
    out: dict[str, int] = {}
    for r in rows:
        code = r["code"].strip()
        if code and code.upper() not in {k.upper() for k in out}:
            out[code] = r["id"]
    return out


def _match_tasks(subject: str, code_map: dict[str, int]) -> list[dict]:
    if not subject or not code_map:
        return []
    ordered = sorted(code_map.items(), key=lambda kv: len(kv[0]), reverse=True)
    pat = re.compile(
        r"(?<![A-Za-z0-9])(" + "|".join(re.escape(c) for c, _ in ordered) + r")(?![A-Za-z0-9])",
        re.IGNORECASE,
    )
    by_upper = {c.upper(): (tid, c) for c, tid in ordered}
    seen, found = set(), []
    for m in pat.finditer(subject):
        tid, canonical = by_upper[m.group(1).upper()]
        if tid not in seen:
            seen.add(tid)
            found.append({"id": tid, "code": canonical})
    return found


@router.get("/{project_id}")
def repo_status(project_id: str):
    path = _project_path(project_id)
    branch = _git(path, "rev-parse", "--abbrev-ref", "HEAD").strip()
    upstream = _git(path, "rev-parse", "--abbrev-ref", "@{u}").strip() or None
    ahead = behind = 0
    if upstream:
        counts = _git(path, "rev-list", "--left-right", "--count", "HEAD...@{u}").split()
        if len(counts) == 2:
            ahead, behind = int(counts[0]), int(counts[1])
    changes = []
    for line in _git(path, "status", "--porcelain=v1").splitlines()[:300]:
        code, file = line[:2], line[3:]
        kind = "untracked" if code == "??" else "staged" if code[0] not in " ?" else "modified"
        changes.append({"code": code.strip() or code, "path": file, "kind": kind})
    task_codes = _task_codes(project_id)
    commits = []
    for line in _git(path, "log", "-n", "25", f"--pretty=format:%H{SEP}%h{SEP}%s{SEP}%an{SEP}%aI{SEP}%D").splitlines():
        h, short, subject, author, date, refs = (line.split(SEP) + [""] * 6)[:6]
        commits.append({"hash": h, "short": short, "subject": subject, "author": author, "date": date,
                        "refs": [r.strip() for r in refs.split(",") if r.strip()],
                        "tasks": _match_tasks(subject, task_codes)})
    branches = []
    fmt = SEP.join(["%(refname:short)", "%(committerdate:iso-strict)", "%(upstream:short)", "%(upstream:track)", "%(subject)"])
    for line in _git(path, "for-each-ref", "--sort=-committerdate", "--count=20", f"--format={fmt}", "refs/heads").splitlines():
        name, date, up, track, subject = (line.split(SEP) + [""] * 5)[:5]
        branches.append({"name": name, "date": date, "upstream": up or None, "track": track.strip("[]"),
                         "subject": subject, "current": name == branch})
    fetch_head = Path(path) / ".git" / "FETCH_HEAD"
    last_fetch = (datetime.fromtimestamp(fetch_head.stat().st_mtime, timezone.utc).isoformat(timespec="seconds")
                  if fetch_head.exists() else None)
    try:
        provider = provider_of(project_id)
    except Exception:  # noqa: BLE001
        provider = None
    return {"project_id": project_id, "path": path, "branch": branch, "provider": provider, "upstream": upstream, "ahead": ahead,
            "behind": behind, "changes": changes, "commits": commits, "branches": branches,
            "remotes": _remotes(path), "last_fetch": last_fetch, "task_codes": task_codes}


@router.post("/{project_id}/fetch")
def repo_fetch(project_id: str):
    """`git fetch --all --prune`: solo descarga referencias; no toca la copia de trabajo."""
    path = _project_path(project_id)
    try:
        p = subprocess.run(["git", "-C", path, "fetch", "--all", "--prune"], capture_output=True, text=True, timeout=45,
                           env={**__import__("os").environ, "GIT_TERMINAL_PROMPT": "0"})
    except subprocess.TimeoutExpired:
        raise HTTPException(504, "GitLab no respondió en 45 s (¿estás conectado a la VPN?)")
    if p.returncode != 0:
        raise HTTPException(502, (p.stderr or p.stdout).strip()[-600:] or "git fetch falló")
    _cache.pop(project_id, None)
    publish("repo.fetched", {"project_id": project_id})
    return {"ok": True, "output": (p.stderr + p.stdout).strip()[-2000:]}


def _gl(base: str, token: str, path: str):
    req = urllib.request.Request(f"{base}/api/v4{path}", headers={"PRIVATE-TOKEN": token, "User-Agent": "ai-orchestrator"})
    with urllib.request.urlopen(req, timeout=6) as r:
        return json.loads(r.read().decode() or "null")


@router.get("/{project_id}/gitlab")
def repo_gitlab(project_id: str, refresh: bool = False):
    cfg = settings.load()
    base, token = cfg.get("gitlab_url", "").rstrip("/"), secrets.get("gitlab_token")
    if not token:
        return {"configured": False, "gitlab_url": base}
    path = _project_path(project_id)
    host = urllib.parse.urlparse(base).hostname
    remote = next((r for r in _remotes(path) if r["host"] == host), None)
    if not remote:
        return {"configured": True, "error": f"Ningún remoto del repositorio apunta a {host}"}
    hit = _cache.get(project_id)
    if hit and not refresh and time.time() - hit[0] < 30:
        return hit[1]
    pid = urllib.parse.quote(remote["path"], safe="")
    try:
        proj = _gl(base, token, f"/projects/{pid}")
        mrs = _gl(base, token, f"/projects/{pid}/merge_requests?state=opened&per_page=20&order_by=updated_at")
        pipes = _gl(base, token, f"/projects/{pid}/pipelines?per_page=12")
    except urllib.error.HTTPError as e:
        msg = {401: "El token de GitLab no es válido o caducó", 403: "El token no tiene permiso de lectura (read_api)",
               404: f"GitLab no encuentra el proyecto {remote['path']}"}.get(e.code, f"GitLab respondió {e.code}")
        return {"configured": True, "error": msg}
    except (urllib.error.URLError, TimeoutError, OSError):
        return {"configured": True, "error": "No se pudo conectar con GitLab. ¿Estás conectado a la VPN?"}
    out = {
        "configured": True, "remote": remote["path"], "web_url": proj.get("web_url"),
        "default_branch": proj.get("default_branch"),
        "merge_requests": [{"iid": m["iid"], "title": m["title"], "author": (m.get("author") or {}).get("name"),
                            "source": m["source_branch"], "target": m["target_branch"], "draft": m.get("draft", False),
                            "updated_at": m["updated_at"], "web_url": m["web_url"],
                            "conflicts": m.get("has_conflicts", False)} for m in mrs],
        "pipelines": [{"id": p["id"], "status": p["status"], "ref": p["ref"], "sha": p["sha"][:8],
                       "updated_at": p.get("updated_at") or p.get("created_at"), "web_url": p["web_url"]} for p in pipes],
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    _cache[project_id] = (time.time(), out)
    return out


# ---------------------------------------------------------------- GitHub
PR_STATUS = {"success": "success", "failure": "failed", "cancelled": "canceled", "skipped": "skipped",
             "timed_out": "failed", "action_required": "manual", "in_progress": "running", "queued": "pending",
             "waiting": "pending", "requested": "pending", "pending": "pending"}


def _github_host(api: str) -> str:
    """api.github.com → github.com; GitHub Enterprise https://ghe.empresa/api/v3 → ghe.empresa."""
    host = urllib.parse.urlparse(api).hostname or ""
    return "github.com" if host == "api.github.com" else host


def _gh(api: str, token: str, path: str):
    req = urllib.request.Request(f"{api}{path}", headers={"Authorization": f"Bearer {token}", "User-Agent": "ai-orchestrator",
                                                           "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=6) as r:
        return json.loads(r.read().decode() or "null")


@router.get("/{project_id}/github")
def repo_github(project_id: str, refresh: bool = False):
    cfg = settings.load()
    api, token = (cfg.get("github_url") or "https://api.github.com").rstrip("/"), secrets.get("github_token")
    if not token:
        return {"configured": False, "provider": "github", "github_url": api}
    path = _project_path(project_id)
    host = _github_host(api)
    remote = next((r for r in _remotes(path) if r["host"] == host), None)
    if not remote:
        return {"configured": True, "provider": "github", "error": f"Ningún remoto del repositorio apunta a {host}"}
    key = f"gh:{project_id}"
    hit = _cache.get(key)
    if hit and not refresh and time.time() - hit[0] < 30:
        return hit[1]
    slug = remote["path"]
    try:
        repo = _gh(api, token, f"/repos/{slug}")
        pulls = _gh(api, token, f"/repos/{slug}/pulls?state=open&per_page=20&sort=updated&direction=desc")
        runs = (_gh(api, token, f"/repos/{slug}/actions/runs?per_page=12") or {}).get("workflow_runs", [])
    except urllib.error.HTTPError as e:
        msg = {401: "El token de GitHub no es válido o caducó", 403: "El token no tiene permiso de lectura del repositorio",
               404: f"GitHub no encuentra el repositorio {slug}"}.get(e.code, f"GitHub respondió {e.code}")
        return {"configured": True, "provider": "github", "error": msg}
    except (urllib.error.URLError, TimeoutError, OSError):
        return {"configured": True, "provider": "github", "error": "No se pudo conectar con GitHub. Revisa tu conexión."}
    out = {
        "configured": True, "provider": "github", "remote": slug, "web_url": repo.get("html_url"),
        "default_branch": repo.get("default_branch"),
        "merge_requests": [{"iid": p["number"], "title": p["title"], "author": (p.get("user") or {}).get("login"),
                            "source": p["head"]["ref"], "target": p["base"]["ref"], "draft": p.get("draft", False),
                            "updated_at": p["updated_at"], "web_url": p["html_url"], "conflicts": False} for p in pulls],
        "pipelines": [{"id": r["id"], "status": PR_STATUS.get(r.get("conclusion") or r.get("status"), r.get("status")),
                       "ref": r["head_branch"], "sha": (r.get("head_sha") or "")[:8], "name": r.get("name"),
                       "updated_at": r.get("updated_at"), "web_url": r["html_url"]} for r in runs],
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    _cache[key] = (time.time(), out)
    return out


def provider_of(project_id: str) -> str | None:
    """'gitlab', 'github' o None según los remotos del repositorio y las direcciones configuradas."""
    cfg = settings.load()
    hosts = {r["host"] for r in _remotes(_project_path(project_id))}
    gl = urllib.parse.urlparse(cfg.get("gitlab_url") or "").hostname
    if gl and gl in hosts:
        return "gitlab"
    if _github_host(cfg.get("github_url") or "https://api.github.com") in hosts:
        return "github"
    if any(h and "gitlab" in h for h in hosts):
        return "gitlab"
    return None


@router.get("/{project_id}/hosting")
def repo_hosting(project_id: str, refresh: bool = False):
    """Merge/pull requests y pipelines del proveedor que corresponda al repositorio (GitLab o GitHub)."""
    provider = provider_of(project_id)
    if provider == "github":
        return repo_github(project_id, refresh)
    if provider == "gitlab":
        return {**repo_gitlab(project_id, refresh), "provider": "gitlab"}
    return {"configured": False, "provider": None, "error": "El repositorio no tiene un remoto de GitLab ni de GitHub"}
