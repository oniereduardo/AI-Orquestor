"""Instala o retira la entrega automática del buzón en la configuración de cada agente.

- claude-hook: hooks SessionStart y UserPromptSubmit en ~/.claude/settings.json (se fusiona, no se reemplaza).
- antigravity-hook: clave «ai-orchestrator-inbox» en ~/.gemini/config/hooks.json.
- opencode-plugin: plugin ~/.config/opencode/plugins/orch-inbox.js.

Antes de modificar un archivo existente se guarda una copia «<archivo>.orch-bak». Todo es idempotente.
"""
import json
import os
import platform
import shlex
import shutil
from pathlib import Path

from ..config import ORCH_ROOT

MARK = "inbox --hook"


def _is_windows() -> bool:
    return platform.system() == "Windows"


def _orch() -> str:
    return str(ORCH_ROOT / "bin" / ("orch.cmd" if _is_windows() else "orch"))


def _home(rel: str) -> Path:
    return Path(os.path.expanduser(rel))


def target(delivery: str) -> Path | None:
    return {"claude-hook": _home("~/.claude/settings.json"),
            "antigravity-hook": _home("~/.gemini/config/hooks.json"),
            "opencode-plugin": _home("~/.config/opencode/plugins/orch-inbox.js")}.get(delivery)


def _cmd(agent: str, flag: str = "") -> str:
    if _is_windows():
        agent_flag = "" if agent == "Claude Code" else f' --agent "{agent.replace(chr(34), "")}"'
        return f'"{_orch()}" inbox --hook{flag}{agent_flag}'
    env = "" if agent == "Claude Code" else f"ORCH_AGENT={shlex.quote(agent)} "
    return f"{env}{shlex.quote(_orch())} inbox --hook{flag} 2>/dev/null || true"


def _read_json(p: Path) -> dict:
    if not p.exists():
        return {}
    try:
        data = json.loads(p.read_text(encoding="utf-8") or "{}")
    except json.JSONDecodeError as e:
        raise ValueError(f"{p} no es JSON válido; corrígelo antes de instalar ({e})")
    return data if isinstance(data, dict) else {}


def _write(p: Path, text: str) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    if p.exists():
        shutil.copy2(p, p.with_name(p.name + ".orch-bak"))
    p.write_text(text, encoding="utf-8")


def opencode_plugin(agent: str) -> str:
    return f'''// Instalado por Spec2Ship AI Orquestor: inyecta en el contexto los mensajes del panel para {agent}.
import {{ execFileSync }} from "node:child_process";

const ORCH = {json.dumps(_orch())};

function fetchInbox(cwd) {{
  try {{
    return execFileSync(ORCH, ["inbox", "--hook=plain"], {{
      input: JSON.stringify({{ cwd: cwd || process.cwd() }}),
      encoding: "utf8",
      timeout: 3000,
      shell: process.platform === "win32",
      env: {{ ...process.env, ORCH_AGENT: {json.dumps(agent)} }},
      stdio: ["pipe", "pipe", "ignore"],
    }}).trim();
  }} catch {{
    return "";
  }}
}}

export const OrchInboxPlugin = async ({{ directory, worktree }} = {{}}) => {{
  const cwd = directory || worktree || process.cwd();
  return {{
    "experimental.chat.system.transform": async (_input, output) => {{
      const text = fetchInbox(cwd);
      if (text && Array.isArray(output?.system)) output.system.push(text);
    }},
  }};
}};

export default OrchInboxPlugin;
'''


def _render(delivery: str, agent: str, install: bool) -> str | None:
    """Contenido nuevo del archivo (None = borrar el archivo)."""
    p = target(delivery)
    if delivery == "claude-hook":
        cfg = _read_json(p)
        hooks = cfg.setdefault("hooks", {})
        for ev in ("SessionStart", "UserPromptSubmit"):
            groups = [g for g in hooks.get(ev, []) if not any(MARK in h.get("command", "") for h in g.get("hooks", []))]
            if install:
                groups.append({"hooks": [{"type": "command", "command": _cmd(agent), "timeout": 5}]})
            if groups:
                hooks[ev] = groups
            else:
                hooks.pop(ev, None)
        if not hooks:
            cfg.pop("hooks", None)
        return json.dumps(cfg, indent=2, ensure_ascii=False) + "\n"
    if delivery == "antigravity-hook":
        cfg = _read_json(p)
        cfg.pop("ai-orchestrator-inbox", None)
        if install:
            entry = [{"type": "command", "command": _cmd(agent, "=antigravity"), "timeout": 5}]
            cfg["ai-orchestrator-inbox"] = {"SessionStart": entry, "PreInvocation": entry}
        return json.dumps(cfg, indent=2, ensure_ascii=False) + "\n"
    if delivery == "opencode-plugin":
        return opencode_plugin(agent) if install else None
    raise ValueError(f"El tipo de entrega «{delivery}» no se instala automáticamente")


def plan(delivery: str, agent: str, install: bool = True) -> dict:
    """Qué cambiaría, sin tocar nada."""
    p = target(delivery)
    if not p:
        raise ValueError(f"El tipo de entrega «{delivery}» no se instala automáticamente")
    new = _render(delivery, agent, install)
    old = p.read_text(encoding="utf-8") if p.exists() else None
    return {"file": str(p), "exists": old is not None, "changes": new != old, "action": "install" if install else "uninstall",
            "old_content": old, "content": new, "backup": str(p.with_name(p.name + ".orch-bak")) if old is not None else None}


def apply(delivery: str, agent: str, install: bool = True) -> dict:
    out = plan(delivery, agent, install)
    p = Path(out["file"])
    if out["changes"]:
        if out["content"] is None:
            shutil.move(str(p), str(p.with_name(p.name + ".orch-bak")))
        else:
            _write(p, out["content"])
    out.pop("content", None)
    out.pop("old_content", None)
    return out
