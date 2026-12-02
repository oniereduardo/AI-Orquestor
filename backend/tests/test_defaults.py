"""Instalación nueva: contenido inicial neutro y sin acciones específicas de un equipo."""
import os
import re
from pathlib import Path

import pytest

from app.config import APP_ROOT
from app.services import defaults

def _private_terms() -> list[str]:
    """Términos privados del usuario (nombres de su empresa o proyectos) que no deben aparecer en el producto.

    Se leen de ORCH_PRIVATE_TERMS (separados por comas) o de ~/.ai-orchestrator/private-terms.txt, nunca del
    repositorio, para no publicar la propia lista.
    """
    env = os.environ.get("ORCH_PRIVATE_TERMS")
    if env:
        return [t.strip() for t in env.split(",") if t.strip()]
    f = Path.home() / ".ai-orchestrator" / "private-terms.txt"
    if f.exists():
        return [l.strip() for l in f.read_text(encoding="utf-8").splitlines() if l.strip() and not l.startswith("#")]
    return []


def test_seed_creates_missing_and_never_overwrites(tmp_path, monkeypatch):
    monkeypatch.setattr(defaults, "ORCH_ROOT", tmp_path)
    created = defaults.seed()
    assert set(created) == {"core-rules/", "skills/", "ORCHESTRATOR.md", "mcps/mcps.json"}
    assert (tmp_path / "core-rules" / "00-orchestrator-protocol.md").exists()
    assert len([d for d in (tmp_path / "skills").iterdir() if d.is_dir()]) == 11
    (tmp_path / "ORCHESTRATOR.md").write_text("mío")
    assert defaults.seed() == []  # segunda vez: nada que crear
    assert (tmp_path / "ORCHESTRATOR.md").read_text() == "mío"


def test_defaults_have_no_personal_data():
    terms = _private_terms()
    if not terms:
        pytest.skip("sin lista de términos privados (ORCH_PRIVATE_TERMS o ~/.ai-orchestrator/private-terms.txt)")
    PERSONAL = re.compile("|".join(re.escape(t) for t in terms), re.I)
    hits = [str(f.relative_to(APP_ROOT)) for f in (APP_ROOT / "defaults").rglob("*")
            if f.is_file() and PERSONAL.search(f.read_text(encoding="utf-8", errors="ignore"))]
    assert hits == []


def test_team_specific_actions_are_gone(client):
    ids = {a["id"] for a in client.get("/api/actions").json()}
    assert not ids & {"sync-swagger", "import-workflow", "migrate", "cleanup-plan"}
    assert client.post("/api/actions/import-workflow", json={"project_id": "alpha"}).status_code in (404, 405)
    assert client.get("/api/actions/cleanup-plan").status_code in (404, 405)
