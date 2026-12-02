"""Integraciones (GitLab, GitHub, Basecamp; Jira próximamente): estado, credenciales, prueba de conexión y baja.

Los tokens y credenciales se guardan con services.secrets (llavero del sistema) y nunca se devuelven.
"""
import json
import os
import platform
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .. import settings
from ..events import publish
from ..db import get_conn
from ..services import git_connections as gc
from ..services import secrets

router = APIRouter(prefix="/api/integrations", tags=["integrations"])

CATALOG = {
    "gitlab": {"name": "GitLab", "desc": "Ramas, merge requests y pipelines", "url_key": "gitlab_url",
               "secrets": {"token": "gitlab_token"}, "url_example": "https://gitlab.com"},
    "github": {"name": "GitHub", "desc": "Ramas, pull requests y GitHub Actions", "url_key": "github_url",
               "secrets": {"token": "github_token"}, "url_example": "https://api.github.com"},
    "basecamp": {"name": "Basecamp", "desc": "Publicación del reporte mensual como to-dos",
                 "secrets": {"client_id": "basecamp_client_id", "client_secret": "basecamp_client_secret",
                             "refresh_token": "basecamp_refresh_token"}},
    "jira": {"name": "Jira", "desc": "Incidencias y sprints", "soon": True},
}
LEGACY_BC = {"client_id": "BC_CLIENT_ID", "client_secret": "BC_CLIENT_SECRET", "refresh_token": "BC_REFRESH_TOKEN"}
_last_test: dict[str, dict] = {}
UA = "Spec2Ship AI Assistant (local)"


def _legacy_keychain(key: str) -> str:
    """Credenciales de Basecamp guardadas antes a mano en el llavero de macOS (cuenta «basecamp»)."""
    if platform.system() != "Darwin" or os.environ.get("ORCH_SECRETS") == "file":
        return ""
    try:
        p = subprocess.run(["security", "find-generic-password", "-a", "basecamp", "-s", LEGACY_BC[key], "-w"],
                           capture_output=True, text=True, timeout=5)
        return p.stdout.strip() if p.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def basecamp_credentials() -> dict[str, str]:
    """client_id, client_secret y refresh_token: del almacén del orquestador o, si no, del llavero antiguo."""
    out = {k: secrets.get(v) for k, v in CATALOG["basecamp"]["secrets"].items()}
    legacy_off = settings.load().get("basecamp", {}).get("legacy_disabled", False)
    if not all(out.values()) and not legacy_off:
        legacy = {k: _legacy_keychain(k) for k in LEGACY_BC}
        if all(legacy.values()):
            return {**legacy, "source": "legacy"}
    return {**out, "source": "store"}


def _is_git(iid: str) -> bool:
    return gc.get(iid) is not None


def _configured(iid: str) -> bool:
    if _is_git(iid):
        return gc.configured(gc.get(iid))
    c = CATALOG[iid]
    if c.get("soon"):
        return False
    if iid == "basecamp":
        creds = basecamp_credentials()
        return all(creds[k] for k in LEGACY_BC) and bool(settings.load().get("basecamp", {}).get("account_id"))
    return all(secrets.get(v) for v in c["secrets"].values()) and bool(settings.load().get(c["url_key"]))


def _projects_by_connection() -> dict[str, list[dict]]:
    """Qué proyectos usa cada conexión git (elegida a mano o automática por el remoto)."""
    from .repo import _remotes  # import tardío: repo importa este módulo
    from pathlib import Path
    out: dict[str, list[dict]] = {}
    with get_conn() as conn:
        projects = [dict(r) for r in conn.execute("SELECT id, name, path, repo_connection FROM projects ORDER BY name")]
    for p in projects:
        if not (Path(p["path"]) / ".git").exists():
            continue
        c, _ = gc.resolve(p["repo_connection"], _remotes(p["path"]))
        if c:
            out.setdefault(c["id"], []).append({"id": p["id"], "name": p["name"], "auto": not p["repo_connection"]})
    return out


def _public_git(conn: dict, used: dict | None = None) -> dict:
    meta, cat = gc.PROVIDERS[conn["provider"]], CATALOG[conn["provider"]]
    configured, last = gc.configured(conn), _last_test.get(conn["id"])
    where = secrets.where(conn["token_key"])
    return {"id": conn["id"], "provider": conn["provider"], "name": conn["name"], "desc": cat["desc"],
            "primary": conn["primary"], "url": conn["url"], "host": conn["host"], "url_example": meta["url_example"],
            "status": "off" if not configured else ("error" if last and not last["ok"] else "ok"),
            "configured": configured, "fields": ["name", "url", "token"], "store": secrets.store(), "last_test": last,
            "keys": [{"field": "token", "key": conn["token_key"], "where": where,
                      "entry": f"{secrets.SERVICE} › {conn['token_key']}" if where == "keyring" else None}],
            "projects": (used or {}).get(conn["id"], [])}


def _public(iid: str, used: dict | None = None) -> dict:
    if _is_git(iid):
        return _public_git(gc.get(iid), used)
    c, cfg = CATALOG[iid], settings.load()
    configured = _configured(iid)
    last = _last_test.get(iid)
    status = "soon" if c.get("soon") else ("off" if not configured else ("error" if last and not last["ok"] else "ok"))
    out = {"id": iid, "name": c["name"], "desc": c["desc"], "status": status, "configured": configured,
           "fields": [], "store": secrets.store(), "last_test": last}
    if c.get("url_key"):
        out["url"] = cfg.get(c["url_key"], "")
        out["url_example"] = c["url_example"]
        out["fields"] = ["url", "token"]
    # Qué claves hay guardadas y dónde (nunca el valor): entrada del llavero = servicio «ai-orchestrator», cuenta = clave.
    legacy = iid == "basecamp" and basecamp_credentials()["source"] == "legacy"
    out["keys"] = [{"field": f, "key": k, "where": secrets.where(k) or ("legacy" if legacy else None),
                    "entry": f"{secrets.SERVICE} › {k}" if secrets.where(k) == "keyring" else
                             (f"basecamp › {LEGACY_BC[f]}" if legacy and not secrets.where(k) else None)}
                   for f, k in c.get("secrets", {}).items()]
    if iid == "basecamp":
        out["account_id"] = cfg.get("basecamp", {}).get("account_id")
        out["fields"] = ["account_id", "client_id", "client_secret", "refresh_token"]
        out["legacy_keychain"] = basecamp_credentials()["source"] == "legacy"
    return out


@router.get("")
def list_integrations():
    """Integraciones del catálogo; tras GitLab y GitHub, sus conexiones adicionales."""
    used = _projects_by_connection()
    items = []
    for iid in CATALOG:
        if iid in gc.PROVIDERS:
            items += [_public_git(c, used) for c in gc.all_connections() if c["provider"] == iid]
        else:
            items.append(_public(iid))
    return {"integrations": items, "store": secrets.store()}


class IntegrationIn(BaseModel):
    name: Optional[str] = Field(None, max_length=80)
    url: Optional[str] = Field(None, max_length=300)
    token: Optional[str] = Field(None, max_length=500)
    account_id: Optional[int] = None
    client_id: Optional[str] = Field(None, max_length=300)
    client_secret: Optional[str] = Field(None, max_length=300)
    refresh_token: Optional[str] = Field(None, max_length=1000)


def _get(iid: str) -> dict:
    if _is_git(iid):
        return CATALOG[gc.get(iid)["provider"]]
    if iid not in CATALOG:
        raise HTTPException(404, f"Integración '{iid}' no existe")
    if CATALOG[iid].get("soon"):
        raise HTTPException(409, f"{CATALOG[iid]['name']} estará disponible próximamente")
    return CATALOG[iid]


@router.put("/{iid}")
def save_integration(iid: str, body: IntegrationIn):
    c = _get(iid)
    data = body.model_dump(exclude_none=True)
    if _is_git(iid):
        if "url" in data and not data["url"].startswith("https://"):
            raise HTTPException(400, "La dirección debe empezar por https://")
        conn = gc.update(iid, url=data.get("url"), name=data.get("name"))
        if "token" in data:
            secrets.put(conn["token_key"], data["token"])
        _last_test.pop(iid, None)
        publish("integration.updated", {"id": iid})
        return _public(iid)
    if "url" in data:
        if not data["url"].startswith("https://"):
            raise HTTPException(400, "La dirección debe empezar por https://")
        settings.update({c["url_key"]: data["url"].rstrip("/")})
    if iid == "basecamp" and "account_id" in data:
        settings.update({"basecamp": {**settings.load().get("basecamp", {}), "account_id": data["account_id"]}})
    for field, key in c.get("secrets", {}).items():
        if field in data:
            secrets.put(key, data[field])
    _last_test.pop(iid, None)
    publish("integration.updated", {"id": iid})
    return _public(iid)


def _delete_legacy_basecamp() -> list[str]:
    """Borra las entradas antiguas del llavero (cuenta «basecamp»). Devuelve las que se borraron."""
    if platform.system() != "Darwin" or os.environ.get("ORCH_SECRETS") == "file":
        return []
    removed = []
    for svc in LEGACY_BC.values():
        try:
            if subprocess.run(["security", "delete-generic-password", "-a", "basecamp", "-s", svc],
                              capture_output=True, timeout=5).returncode == 0:
                removed.append(svc)
        except (OSError, subprocess.SubprocessError):
            pass
    return removed


class ConnectionIn(BaseModel):
    provider: str = Field(..., pattern="^(gitlab|github)$")
    name: str = Field(..., min_length=1, max_length=80)
    url: str = Field(..., max_length=300)
    token: str = Field("", max_length=500)


@router.post("", status_code=201)
def add_connection(body: ConnectionIn):
    """Otra conexión de GitLab o GitHub (otro servidor u otra cuenta en el mismo servidor)."""
    if not body.url.startswith("https://"):
        raise HTTPException(400, "La dirección debe empezar por https://")
    conn = gc.create(body.provider, body.name, body.url)
    if body.token:
        secrets.put(conn["token_key"], body.token)
    publish("integration.updated", {"id": conn["id"], "created": True})
    return _public(conn["id"])


@router.delete("/{iid}")
def remove_integration(iid: str):
    c = _get(iid)
    if _is_git(iid):
        extra = gc.is_extra(iid)
        gc.remove(iid)
        released = []
        if extra:  # los proyectos que la tenían elegida vuelven a la conexión automática
            with get_conn() as conn:
                released = [r["id"] for r in conn.execute("SELECT id FROM projects WHERE repo_connection=?", (iid,))]
                conn.execute("UPDATE projects SET repo_connection='' WHERE repo_connection=?", (iid,))
        _last_test.pop(iid, None)
        publish("integration.updated", {"id": iid, "removed": True})
        return {**({} if extra else _public(iid)), "id": iid, "removed": True, "deleted": extra,
                "projects_released": released, "note": "Las claves se borraron de este equipo.", "legacy_removed": []}
    for key in c.get("secrets", {}).values():
        secrets.put(key, "")
    legacy_removed = []
    if iid == "basecamp":
        # Quitar = Basecamp deja de estar configurado: también las credenciales antiguas (y, por si alguna
        # no se pudiera borrar, se marcan como no utilizables hasta que se vuelva a configurar).
        legacy_removed = _delete_legacy_basecamp()
        settings.update({"basecamp": {**settings.load().get("basecamp", {}), "legacy_disabled": True}})
    _last_test.pop(iid, None)
    publish("integration.updated", {"id": iid, "removed": True})
    return {**_public(iid), "note": "Las claves se borraron de este equipo.", "legacy_removed": legacy_removed}


def _http(url: str, headers: dict, data: bytes | None = None):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, **headers})
    with urllib.request.urlopen(req, timeout=8) as r:
        return json.loads(r.read().decode() or "null")


def _test(iid: str) -> tuple[bool, str]:
    cfg = settings.load()
    conn = gc.get(iid)
    try:
        if conn and conn["provider"] == "gitlab":
            me = _http(f"{conn['url']}/api/v4/user", {"PRIVATE-TOKEN": gc.token(conn)})
            return True, f"Conectado como {me.get('username')}"
        if conn and conn["provider"] == "github":
            me = _http(f"{conn['url']}/user", {"Authorization": f"Bearer {gc.token(conn)}",
                                               "Accept": "application/vnd.github+json"})
            return True, f"Conectado como {me.get('login')}"
        if iid == "basecamp":
            creds = basecamp_credentials()
            tok = _http("https://launchpad.37signals.com/authorization/token", {}, urllib.parse.urlencode({
                "type": "refresh", "refresh_token": creds["refresh_token"], "client_id": creds["client_id"],
                "client_secret": creds["client_secret"]}).encode())["access_token"]
            ua = cfg.get("basecamp", {}).get("user_agent") or UA
            me = _http(f"https://3.basecampapi.com/{cfg['basecamp']['account_id']}/my/profile.json",
                       {"Authorization": f"Bearer {tok}", "User-Agent": ua})
            return True, f"Conectado como {me.get('name')}"
    except urllib.error.HTTPError as e:
        return False, {401: "La clave no es válida o caducó", 403: "La clave no tiene permiso suficiente",
                       404: "No se encontró la cuenta o la dirección"}.get(e.code, f"El servicio respondió {e.code}")
    except (urllib.error.URLError, TimeoutError, OSError, KeyError, ValueError):
        return False, f"No se pudo conectar con {conn['name'] if conn else CATALOG[iid]['name']}. Revisa la dirección o tu conexión."
    return False, "Integración desconocida"


class AdoptIn(BaseModel):
    remove_legacy: bool = False


@router.post("/basecamp/adopt-legacy")
def adopt_legacy(body: AdoptIn):
    """Copia las credenciales antiguas de Basecamp (llavero, cuenta «basecamp») al almacén del orquestador."""
    settings.update({"basecamp": {**settings.load().get("basecamp", {}), "legacy_disabled": False}})
    legacy = {k: _legacy_keychain(k) for k in LEGACY_BC}
    if not all(legacy.values()):
        raise HTTPException(404, "No se encontraron las credenciales antiguas de Basecamp en el llavero")
    stored = {f: secrets.put(CATALOG["basecamp"]["secrets"][f], v) for f, v in legacy.items()}
    removed = []
    if body.remove_legacy and all(w == "keyring" for w in stored.values()):
        removed = _delete_legacy_basecamp()
    publish("integration.updated", {"id": "basecamp", "adopted": True})
    return {**_public("basecamp"), "adopted": list(stored), "stored_in": sorted(set(stored.values())), "legacy_removed": removed}


@router.post("/{iid}/test")
def test_integration(iid: str):
    _get(iid)
    if not _configured(iid):
        raise HTTPException(400, "Falta configurar la dirección o las claves")
    ok, detail = _test(iid)
    _last_test[iid] = {"ok": ok, "detail": detail, "at": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    publish("integration.tested", {"id": iid, "ok": ok})
    return _public(iid)
