"""Modelos Pydantic de entrada."""
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

Status = Literal["pending", "planning", "in_progress", "testing", "done"]
Priority = Literal["low", "medium", "high", "critical"]


class ProjectIn(BaseModel):
    id: Optional[str] = Field(None, description="slug; si falta se deriva del nombre")
    name: str
    path: str
    description: str = ""
    stack: str = ""
    color: str = ""
    analyzer: str = Field("auto", pattern=r"^[a-z0-9][a-z0-9-]{0,39}$", description="auto, manual o el id de un analizador")
    repo_connection: str = Field("", pattern=r"^([a-z0-9][a-z0-9-]{0,59})?$",
                                 description="'' = automática; o el id de una conexión de GitLab/GitHub")


class ProjectPatch(BaseModel):
    name: Optional[str] = None
    path: Optional[str] = None
    description: Optional[str] = None
    stack: Optional[str] = None
    color: Optional[str] = None
    analyzer: Optional[str] = Field(None, pattern=r"^[a-z0-9][a-z0-9-]{0,39}$")
    repo_connection: Optional[str] = Field(None, pattern=r"^([a-z0-9][a-z0-9-]{0,59})?$")


class TaskIn(BaseModel):
    project_id: str
    title: str
    code: Optional[str] = None
    parent_id: Optional[int] = None
    description: str = ""
    status: Status = "pending"
    priority: Priority = "medium"
    agent: str = ""
    plan: str = ""
    tags: list[str] = []
    files: list[str] = []
    sprint: str = ""
    estimated_hours: Optional[float] = Field(None, ge=0, le=2000)


class SubtaskIn(BaseModel):
    title: str
    code: Optional[str] = None
    description: str = ""
    status: Status = "pending"
    priority: Optional[Priority] = None
    agent: str = ""
    tags: list[str] = []
    estimated_hours: Optional[float] = Field(None, ge=0, le=2000)


class TaskPatch(BaseModel):
    title: Optional[str] = None
    code: Optional[str] = None
    description: Optional[str] = None
    status: Optional[Status] = None
    priority: Optional[Priority] = None
    agent: Optional[str] = None
    plan: Optional[str] = None
    tags: Optional[list[str]] = None
    files: Optional[list[str]] = None
    sprint: Optional[str] = None
    parent_id: Optional[int] = None
    estimated_hours: Optional[float] = Field(None, ge=0, le=2000)
    commits: Optional[list[str]] = None
    note: Optional[str] = Field(None, description="mensaje que se guarda en el log junto al cambio")


class LogIn(BaseModel):
    message: str
    kind: Literal["log", "status", "plan", "test", "handoff", "note", "decision"] = "log"
    level: Literal["info", "warn", "error", "success"] = "info"
    agent: str = ""
    data: dict[str, Any] = {}


class PlanIn(BaseModel):
    plan: str
    agent: str = ""
    set_status: bool = True
    estimated_hours: Optional[float] = Field(None, ge=0, le=2000)


class TestRunIn(BaseModel):
    status: Literal["passed", "failed", "error", "skipped"]
    suite: str = ""
    command: str = ""
    passed: int = 0
    failed: int = 0
    skipped: int = 0
    duration_ms: Optional[int] = None
    output: str = ""
    agent: str = ""


class DocWrite(BaseModel):
    path: str
    content: str


class McpRun(BaseModel):
    args: list[str] = []
    confirm: bool = False
    timeout: int = Field(60, ge=1, le=900)
    project_id: Optional[str] = None


class McpPatch(BaseModel):
    enabled: bool


class NodeIn(BaseModel):
    id: Optional[str] = None
    type: Literal["project", "use_case"] = "use_case"
    project_id: Optional[str] = None
    label: str
    description: str = ""
    status: Literal["planned", "implemented", "tested"] = "planned"
    tags: list[str] = []
    meta: dict[str, Any] = {}


class NodePatch(BaseModel):
    label: Optional[str] = None
    description: Optional[str] = None
    status: Optional[Literal["planned", "implemented", "tested"]] = None
    tags: Optional[list[str]] = None
    meta: Optional[dict[str, Any]] = None


class EdgeIn(BaseModel):
    source: str
    target: str
    type: Literal["belongs_to", "depends_on", "triggers", "cross_project_link"]
    relation_label: str = ""
    description: str = ""


class GraphSyncIn(BaseModel):
    project_id: Optional[str] = None


class ProjectRef(BaseModel):
    project_id: str


class ProjectMapIn(BaseModel):
    project_id: str
    write_to_repo: bool = Field(False, description="también escribe PROJECT_MAP.md en la raíz del repo")


class ClaimIn(BaseModel):
    task_id: int
    agent: str


class HandoffIn(BaseModel):
    task_id: int
    from_agent: str
    to_agent: str
    summary: str
    files: list[str] = []
    status: Optional[Status] = None
    notify: bool = True


class MonthlyReportIn(BaseModel):
    month: str = Field(..., pattern=r"^\d{4}-\d{2}$")
    project_id: Optional[str] = None
    project_ids: list[str] = []


class NotifyIn(BaseModel):
    title: str
    message: str
    store: bool = True
