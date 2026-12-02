# Spec2Ship AI Orquestor

> [Leer en español](README.md) · [Getting Started Guide (EN)](docs/getting-started.en.md) · [Guía de inicio (ES)](docs/getting-started.es.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [License (GPLv3)](LICENSE)

Local orchestrator for working with multiple AI coding agents (Claude Code, Antigravity, OpenCode, Cursor, Codex, Gemini CLI, or custom agents) across your projects: tasks, plan approvals, handoffs, messaging, rules, skills, connectors, use-case network, and a Mission Control web dashboard.

No login required: the backend binds strictly to `127.0.0.1`. Write requests require `X-Orchestrator-Client` and the local Bearer token stored in `config.json` (handled automatically by the dashboard and `orch`).

## Installation

Requirements: **Git**, **Python 3.11+**, and **Node.js 18+**.

```bash
# macOS and Linux
curl -fsSL https://raw.githubusercontent.com/oniereduardo/AI-Orquestor/main/install.sh | bash
```

```powershell
# Windows (PowerShell 5.1+)
irm https://raw.githubusercontent.com/oniereduardo/AI-Orquestor/main/install.ps1 | iex
```

The installer places application code in `~/.ai-orchestrator/app` and keeps all user data (`config.json`, SQLite database, rules, skills, artifacts, backups) in `~/.ai-orchestrator`. It adds `orch` to your `PATH`, starts the backend, and opens `http://127.0.0.1:8000` with the first-run onboarding wizard.

Options: `ORCH_ROOT=<folder>`, `ORCH_PORT=<port>`, `--branch <branch>`, `--no-start`, `--no-path`.

## Daily usage

```bash
~/.ai-orchestrator/start.sh --api   # starts the backend (serves the dashboard on :8000)
~/.ai-orchestrator/stop.sh
orch open [folder] [--view tasks]   # starts if needed and opens the dashboard
orch status                         # active tasks and unread messages
orch version                        # installed and running backend version
orch update                         # pulls updates, installs dependencies, rebuilds, and restarts
orch-test                           # runs backend + frontend tests on an isolated temp copy
```

For a complete walkthrough (first project, agent hooks & instructions, integrations, and plan approval flow), see [docs/getting-started.en.md](docs/getting-started.en.md).

## Automatic message delivery & instructions

For **Claude Code**, **Antigravity**, and **OpenCode**, the dashboard can install both automatic inbox delivery and global orchestrator instructions (with a diff preview, explicit confirmation, and `.orch-bak` backup):

- **Claude Code:** hooks `SessionStart` / `UserPromptSubmit` in `~/.claude/settings.json` + instructions in `~/.claude/CLAUDE.md`.
- **Antigravity:** hooks `SessionStart` / `PreInvocation` in `~/.gemini/config/hooks.json` + instructions in `~/.gemini/GEMINI.md`.
- **OpenCode:** plugin `~/.config/opencode/plugins/orch-inbox.js` + instructions in `~/.config/opencode/AGENTS.md`.

## Autostart

Optional and disabled by default (**Settings › System** or last onboarding step). Installs a macOS LaunchAgent (`~/Library/LaunchAgents/com.ai-orchestrator.backend.plist`), a Linux systemd user service, or a Windows Startup entry.

## Starter content

On first start, the backend seeds missing files in your data folder from `defaults/`: protocol and role notes (`core-rules/`), 11 generic skills (`skills/`), `ORCHESTRATOR.md`, and an empty MCP registry. Existing files are never overwritten. Third-party skills are distributed under the MIT license — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Secrets

Integration tokens (GitLab, GitHub, Basecamp) are stored in your OS credential store (macOS Keychain, Linux Secret Service, or Windows Credential Manager) via `keyring`. If unavailable — or when `ORCH_SECRETS=file` is set — they fall back to `config.json` (`0600`).

## Use-case network & analyzers

Each project uses an analyzer (`auto`, `manual`, or a specific ID). Built-in analyzers cover Flutter, JS/TS, Python (in code) plus 17 declarative JSON presets in `backend/app/analyzers/`: **Spring Boot** (Java/Kotlin), Android, Laravel, Rails, Django, .NET, Go, Rust, Elixir, Scala, generic Java/Kotlin, Swift, PHP, Ruby, JS monorepos, Dart, and C/C++.

Add your own analyzer without coding in `~/.ai-orchestrator/analyzers/<id>.json` or from **Settings › Analyzers** (with live testing against a project before saving).

## Testing & contributing

Run `bin/orch-test` (or **Actions › selftest**) to execute the full backend (`pytest`) and frontend (`node --test`) suites against an isolated temporary `ORCH_ROOT` — your real data is never touched. See [CONTRIBUTING.md](CONTRIBUTING.md) to get involved.

## License

Licensed under the **GNU General Public License v3.0 (GPLv3)**. See [LICENSE](LICENSE) and third-party notices in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
