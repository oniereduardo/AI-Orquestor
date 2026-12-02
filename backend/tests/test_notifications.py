"""Avisos de macOS cuando el panel está cerrado (sin suscriptores SSE activos)."""
from app import events
from app.routers import actions


def test_macos_notifications_respect_settings_and_sse(client, monkeypatch):
    sent = []
    monkeypatch.setattr(actions, "_notify", lambda title, msg: sent.append((title, msg)))

    # 1. Con avisos desactivados no se envía nada
    client.patch("/api/settings", json={"notifications": {"enabled": False, "questions": True, "reviews": True, "tests": True, "done": False}})
    client.post("/api/messages", json={"sender": "Claude Code", "recipient": "Usuario", "body": "Hola", "kind": "question"})
    assert sent == []

    # 2. Activados y sin panel abierto (sin suscriptores SSE): notifica mensajes, planes por aprobar y tests fallidos
    client.patch("/api/settings", json={"notifications": {"enabled": True, "questions": True, "reviews": True, "tests": True, "done": False}})
    client.patch("/api/settings", json={"plan_review": "high"})

    client.post("/api/messages", json={"sender": "Claude Code", "recipient": "Usuario", "body": "¿Aprobamos?", "kind": "question"})
    assert len(sent) == 1 and "Claude Code" in sent[-1][0]

    # Mensaje del usuario a un agente NO avisa al usuario
    client.post("/api/messages", json={"sender": "Usuario", "recipient": "Claude Code", "body": "Sí"})
    assert len(sent) == 1

    # Plan pendiente de revisión avisa
    t = client.post("/api/tasks", json={"project_id": "alpha", "code": "NT-001", "title": "Plan urgente", "priority": "high"}).json()
    client.post(f"/api/tasks/{t['id']}/plan", json={"plan": "1. Paso", "agent": "Claude Code"})
    assert len(sent) == 2 and "Plan" in sent[-1][0]

    # Tests fallidos avisan; tests en verde no avisan
    client.post(f"/api/tasks/{t['id']}/tests", json={"status": "failed", "passed": 10, "failed": 2, "suite": "unit"})
    assert len(sent) == 3 and "Fallan" in sent[-1][0]
    client.post(f"/api/tasks/{t['id']}/tests", json={"status": "passed", "passed": 12, "failed": 0, "suite": "unit"})
    assert len(sent) == 3

    # 3. Con un panel abierto (suscriptor SSE activo), no duplica el aviso de macOS
    q = events.subscribe()
    try:
        client.post("/api/messages", json={"sender": "Antigravity", "recipient": "Usuario", "body": "Panel abierto"})
        client.post(f"/api/tasks/{t['id']}/tests", json={"status": "failed", "passed": 0, "failed": 1})
        assert len(sent) == 3
    finally:
        events.unsubscribe(q)

    # Restaurar ajuste por defecto
    client.patch("/api/settings", json={"notifications": {"enabled": False}})
