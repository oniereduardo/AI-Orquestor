"""AI Orchestrator — API local (solo 127.0.0.1; escrituras con token Bearer y X-Orchestrator-Client)."""
import asyncio
from contextlib import asynccontextmanager

from fastapi import HTTPException, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import events, settings
from .config import APP_ROOT, CORS_ORIGINS, DB_PATH, ORCH_ROOT
from .db import init_db, now
from .routers import actions, agents, artifacts, backup, dashboard, docs, graph, mcps, onboarding, projects, repo, skills, tasks, basecamp, search, trash, system, custom_actions, integrations, analyzers
from .routers import settings as settings_router
from .security import LocalOnlyMiddleware

FRONTEND_DIST = APP_ROOT / "frontend" / "dist"


@asynccontextmanager
async def lifespan(_: FastAPI):
    events.bind_loop(asyncio.get_running_loop())
    from .services import defaults
    defaults.seed()  # instalación nueva: reglas, habilidades y registro MCP iniciales
    init_db()
    trash.purge_expired()
    settings.load()  # crea config.json (600) con token si no existe
    from .services import secrets
    secrets.migrate()  # tokens de config.json → llavero del sistema
    backup.maybe_daily_backup()
    yield


app = FastAPI(title="AI Orchestrator", version="1.0.0", lifespan=lifespan,
              description="Estado, reglas, skills, MCPs y grafo de conocimiento del orquestador multi-agente.")
# El orden importa: CORS (último añadido = más externo) responde los preflight; luego el filtro local.
app.add_middleware(LocalOnlyMiddleware)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS,
                   allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
                   allow_methods=["*"],
                   allow_headers=["Content-Type", "Authorization", "X-Orchestrator-Client", "X-Orchestrator-Agent"])

for r in (projects, tasks, docs, skills, mcps, actions, graph, settings_router, onboarding, artifacts, dashboard, agents, repo, basecamp, search, trash, backup, system, custom_actions, integrations, analyzers):
    app.include_router(r.router)


@app.get("/api/health", tags=["meta"])
def health():
    version = (APP_ROOT / "VERSION").read_text().strip() if (APP_ROOT / "VERSION").exists() else "?"
    return {"status": "ok", "version": version, "at": now(), "root": str(ORCH_ROOT), "app": str(APP_ROOT), "db": str(DB_PATH)}


@app.get("/api/events", tags=["meta"])
async def stream(request: Request):
    """Server-Sent Events: cada cambio (tareas, logs, grafo, docs) se emite aquí."""
    q = events.subscribe()

    async def gen():
        try:
            yield "event: ready\ndata: {}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=10)
                    yield f"data: {msg}\n\n"
                except asyncio.TimeoutError:
                    # Evento con nombre (no comentario) para que el cliente detecte streams colgados.
                    yield "event: ping\ndata: {}\n\n"
        finally:
            events.unsubscribe(q)

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# Si existe el build del frontend, se sirve también desde :8000.
if FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(404, f"No existe la ruta /{full_path}")  # la web no debe tapar rutas de la API inexistentes
        target = (FRONTEND_DIST / full_path).resolve()
        if full_path and FRONTEND_DIST in target.parents and target.is_file():
            return FileResponse(target)
        return FileResponse(FRONTEND_DIST / "index.html")
