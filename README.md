# Shopfloor

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Build](https://img.shields.io/badge/build-passing-brightgreen)

Shopfloor is a local-first desktop app that orchestrates AI coding agents — Ollama, Claude Code,
Codex, and Cursor CLI — across your projects. You define a pipeline in `shopfloor.yaml` (or
through the visual builder), point Shopfloor at a task, and it handles running the agents in
isolated git worktrees, managing ports and environment setup, collecting the output, and
optionally grading the result and improving agent skill files for the next run. All of this
happens on your machine. No data leaves without your explicit opt-in.

---

## Platforms

| Platform | Versions |
|----------|----------|
| Windows  | 10+      |
| macOS    | 12+      |
| Linux    | Ubuntu 20.04+, Fedora 36+ |

## Supported Providers

- **Ollama** — local models via REST API
- **Anthropic / Claude Code** — via the official Anthropic Node.js SDK
- **Codex CLI** — via PTY subprocess
- **Cursor CLI** — via PTY subprocess

---

## Quick Start

**1. Install Shopfloor**

```bash
# macOS
brew install shopfloor

# Windows
winget install shopfloor

# Linux / manual
# Download the latest binary from the Releases page
```

Or download a release directly from [GitHub Releases](https://github.com/DanielMPuckett/Shopfloor/releases).

**2. Register a project**

Open Shopfloor and click **Open Project** to select a local directory, or run:

```bash
cd /path/to/your-project
shopfloor init
```

If the project does not have a `shopfloor.yaml`, the setup wizard will walk you through
creating one.

**3. Run your first task**

In the Task Queue view, click **New Task**, enter a description (or paste a GitHub Issue URL),
and click **Run**. Shopfloor will allocate a worktree, run the pipeline, and show you the
output when it completes.

---

## Features

### Live Bidirectional Sync

Edit `shopfloor.yaml` in your editor while Shopfloor is open and the visual builder updates
in real time. Build a pipeline in the UI and the YAML file updates immediately — without
destroying your comments or formatting. Both surfaces are always live; neither is the
"real" one.

### Configurable Pipeline Execution

Every aspect of a pipeline — steps, models, gates, output format, and the improvement loop —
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

Add as many projects as you want. The sidebar lists all registered projects; click to switch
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

gates:
  after_spec: true
  before_merge: true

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

Contributions are welcome. Please read [`CONTRIBUTING.md`](CONTRIBUTING.md) before opening
a pull request. For bugs and feature requests, open a GitHub Issue.

For security vulnerabilities, do not open a public issue — use a
[GitHub Security Advisory](https://github.com/DanielMPuckett/Shopfloor/security/advisories/new)
instead.

---

## License

[MIT](LICENSE)
