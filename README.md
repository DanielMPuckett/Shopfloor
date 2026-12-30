# Shopfloor

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![CI](https://github.com/DanielMPuckett/Shopfloor/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DanielMPuckett/Shopfloor/actions/workflows/ci.yml)

Shopfloor is a local-first desktop app that orchestrates AI coding agents — Ollama, Claude Code,
Codex, and Grok Build — across your projects. You define a pipeline in `shopfloor.yaml` (or
through the visual builder), point Shopfloor at a task, and it handles running the agents in
isolated git worktrees, managing ports and environment setup, collecting the output, and
optionally grading the result and improving agent skill files for the next run. All of this
happens on your machine. No data leaves without your explicit opt-in.

> **This is an early preview. It is not finished**, and parts of it can still change or break. Keep
> your projects in Git. To tell us about a problem, open Settings, About, and choose **Report a
> problem**.

**What works**
- Projects, tasks and boards, new or from a folder or GitHub
- Pipelines that run Claude Code, Codex, Grok Build and Ollama on a copy of your project
- Checks, rules and approvals in a pipeline
- Review of the changes, and pull requests on GitHub
- Courses, and a builder to make your own

**Not there yet**: the [tools](docs/tools/README.md) for electrical engineering, security, IT and
mobile development.

---

## Platforms

| Platform | Versions |
|----------|----------|
| Windows  | 10+      |
| macOS    | 13+      |
| Linux    | Ubuntu 20.04+, Fedora 36+ |

## Supported Providers

- **Ollama** — local models via REST API
- **Anthropic / Claude Code** — via the Claude Agent SDK, with your own Claude account or API key
- **Codex CLI** — via `codex exec`
- **Grok Build** (formerly Cursor) — via `grok --prompt-file`

For Claude, either add an API key in **Settings → Providers → Claude**, or sign in to your own account
with Claude Code: [install it](https://code.claude.com/docs/en/setup), then run `claude auth login` in a
terminal. Shopfloor never sees that sign-in. Why it works this way is in
[ADR-019](docs/adr/ADR-019-claude-sign-in.md).

Agents work in the run's own copy of the project. What each one can do there, and what it can't, is
in [ADR-016](docs/adr/ADR-016-agent-permissions.md).

---

## Quick Start

You need [Git](https://git-scm.com/downloads), and at least one of the AI tools above.

**1. Install Shopfloor**

There is no release yet. Until there is one, [run it from source](#run-from-source). After that, get
the file for your system from [Releases](https://github.com/DanielMPuckett/Shopfloor/releases):

- **Windows**: open `Shopfloor-Setup-<version>.exe` and follow the steps.
- **macOS**: open `Shopfloor-<version>-arm64.dmg` on a Mac with an Apple chip, or
  `Shopfloor-<version>.dmg` on one with an Intel chip. Drag Shopfloor to Applications.
- **Linux**: make `Shopfloor-<version>.AppImage` executable, then open it:

  ```bash
  chmod +x Shopfloor-*.AppImage
  ./Shopfloor-*.AppImage
  ```

  If it says that `libfuse.so.2` is missing, install `libfuse2t64` (Ubuntu 24.04), `libfuse2` (older
  Ubuntu) or `fuse-libs` (Fedora).

  Isolated run spaces also need `bubblewrap`, `socat`, `ripgrep` and `strace`.

On Windows, isolated run spaces have to be set up once: open the Isolated run space and choose
**Set up this computer**. macOS needs nothing.

**2. Add a project**

Click **Open Project** and choose a local Git repository, or clone one by URL. If the project
does not have a `shopfloor.yaml`, the setup wizard walks you through creating one.

**3. Run your first task**

Open the project, enter a task title and description (or import a GitHub issue), and submit it.
Shopfloor creates a worktree, runs the pipeline, and shows each step as it happens.

To review pull requests, open the project's Review page. It connects your GitHub account, and creates a
repository for the project if it has none.

### Run from source

You also need Node.js 22.12 or newer, pnpm 10, and on Linux the build tools for native Node modules
(a C++ compiler and Python).

```bash
git clone https://github.com/DanielMPuckett/Shopfloor.git
cd Shopfloor
pnpm install
pnpm dev
```

---

## Features

### Live Bidirectional Sync

Edit `shopfloor.yaml` in your editor while Shopfloor is open and the visual builder updates
in real time. Build a pipeline in the UI and the YAML file updates immediately — without
destroying your comments or formatting. Both surfaces are always live; neither is the
"real" one.

### Configurable Pipeline Execution

Every aspect of a pipeline — steps, models, rules, output format, and the improvement loop —
is a variable in `shopfloor.yaml` or in the visual builder. No hardcoded workflows.

### Multi-Provider, Composable Routing

Different steps in the same pipeline can use different AI providers. Assign the planning step
to a large model, the implementation step to a local Ollama model, and the review step to
Claude. Switch providers from the UI without editing YAML.

```yaml
pipelines:
  default:
    steps:
      - type: invoke-model
        name: plan
        model: anthropic/claude-sonnet-4-5
      - type: invoke-model
        name: implement
        model: ollama/codellama:34b
      - type: run-tests
      - type: invoke-model
        name: review
        model: anthropic/claude-opus-5-5
```

### Local-First, No Cloud Dependency

All project state, agent transcripts, and run history live in a SQLite database in your
project directory (`.shopfloor/state.db`, gitignored). Credentials are stored in the OS
keychain. No data leaves your machine without your opt-in.

### Multi-Project Hub

Add as many projects as you want. The project menu lists all registered projects; click to switch
or use **Cmd+K** / **Ctrl+K** for a quick switcher. Each project has its own pipeline config,
task queue, and worktree pool.

### Grade-Driven Self-Improvement

After each run, an optional self-improvement agent grades the output on configurable dimensions
(spec adherence, code quality, test coverage). When a grade falls below a threshold, it can
rewrite the relevant agent skill file, re-queue the task, or notify you in the UI. Skill files
are written to your project and reviewed before you commit them.

---

## Configuration

Shopfloor is configured by a `shopfloor.yaml` file in your project root. This file is
committed to source control — it contains no credentials or machine-specific paths.

Minimal example:

```yaml
version: 1

project:
  name: my-app
  max_worktrees: 3
  output:
    mode: pr         # pr | branch | local

pipelines:
  default:
    steps: []        # define steps here or via the visual builder

environment:
  ports:
    - name: app
    - name: db
  setup:
    unix: scripts/setup.sh
    windows: scripts/setup.ps1
  teardown:
    unix: scripts/teardown.sh
    windows: scripts/teardown.ps1

improvement_loop:
  dimensions: []
  triggers:
    manual: true

integrations:
  github:
    repo: owner/repo
  linear:
    team_id: null
```

For the full schema reference and architecture overview, see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

For the tools planned for Shopfloor, none of them built yet, see [`docs/tools/`](docs/tools/README.md).

---

## Contributing

Contributions are welcome. Before opening a pull request, run `pnpm lint`, `pnpm typecheck` and
`pnpm test`. For bugs and feature requests, open a GitHub Issue.

Found a security problem? Please report it privately, as [SECURITY.md](SECURITY.md) says.

---

## License

[MIT](LICENSE)
