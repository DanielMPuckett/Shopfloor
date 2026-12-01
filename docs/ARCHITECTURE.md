# Shopfloor Architecture

**Version**: 1.0 (draft)
**Updated**: 2026-11-20

This document describes the high-level architecture of Shopfloor itself — its component structure,
data flows, source layout, and technology stack. It is the starting point for contributors
who want to understand how the pieces fit together before reading the ADRs or the code.

---

## 1. Component Diagram

```mermaid
graph TD
    subgraph Electron["Electron Main Process"]
        PE[Pipeline Engine]
        WM[Worktree Manager]
        FS[File Watcher]
        IPC[IPC Bridge]
        SI[Self-Improvement Agent]
    end

    subgraph Renderer["React Renderer (UI)"]
        PB[Visual Pipeline Builder]
        PH[Project Hub / Sidebar]
        TQ[Task Queue View]
        GV[Grade / History View]
    end

    subgraph ExecSDK["Provider Layer — SDK / REST"]
        OL[Ollama REST API]
        AN[Anthropic Node.js SDK]
    end

    subgraph ExecPTY["Provider Layer — PTY Subprocess"]
        CD[Codex CLI via node-pty]
        CU[Cursor CLI via node-pty]
    end

    subgraph Storage["Persistence"]
        DB[(SQLite\n.shopfloor/state.db)]
        KC[OS Keychain\nmacOS / Windows / Linux]
    end

    subgraph UserConfig["User Project Files"]
        YML[shopfloor.yaml]
        AST[In-Memory AST]
    end

    %% UI ↔ Main IPC
    PB <-->|IPC| IPC
    PH <-->|IPC| IPC
    TQ <-->|IPC| IPC
    GV <-->|IPC| IPC

    %% Main process internals
    IPC --> PE
    IPC --> WM
    PE --> WM
    PE --> ExecSDK
    PE --> ExecPTY
    PE --> DB
    SI --> DB
    SI --> DB

    %% YAML ↔ UI bidirectional sync
    YML -->|file watcher re-parse| AST
    AST -->|debounced write| YML
    AST <-->|read/mutate| PB
    FS -->|change event| AST

    %% Credentials
    KC -->|read at runtime| PE

    %% Self-improvement
    SI -->|reads transcripts| DB
    SI -->|rewrites skills| UserConfig
```

**Key paths to notice**:

- The `shopfloor.yaml` ↔ AST ↔ Visual Pipeline Builder cycle is a closed loop. Changes from
  either side flow through the shared AST; the file watcher detects external edits.
- The Provider Layer is split into two distinct sub-layers: SDK/REST (Ollama, Anthropic) and
  PTY subprocess (Codex, Cursor). These have different observability characteristics.
- The Self-Improvement Agent reads from the same SQLite store as the Pipeline Engine —
  it does not need a separate data path to access transcripts.
- Credentials never touch the pipeline engine directly; they are retrieved from the OS keychain
  at runtime by whichever provider adapter needs them.

---

## 2. Data Flow Narrative

### 2.1 Task Intake

A task enters Shopfloor through one of four paths:
- **Free-form text** typed in the UI (with optional image attachments)
- **GitHub Issue** fetched via GitHub OAuth/PAT integration
- **Linear ticket** fetched via Linear OAuth/API key integration
- **Structured ticket** (title + description + acceptance criteria + specialist hints)

All inputs are normalized to an internal `Task` record and written to SQLite before the pipeline
starts. If the step's assigned model does not support vision, any attached images are passed
through local OCR (Tesseract) and the extracted text is appended to the prompt.

### 2.2 Pipeline Execution

1. The Pipeline Engine reads the task and the active pipeline definition from the in-memory AST
   (which reflects the current `shopfloor.yaml`).
2. The Worktree Manager allocates a worktree from the pool (up to `max_worktrees`; queues if full).
3. Dynamic ports are allocated (OS free-port scan) and injected as `SHOPFLOOR_PORT_<NAME>` env
   vars before the setup script runs.
4. Each pipeline step is executed in order:
   - `invoke-model` steps route to the appropriate provider adapter (SDK/REST or PTY).
   - `run-shell`, `run-tests`, and other tool steps run in the worktree environment.
   - `human-gate` steps pause execution and surface a diff/preview in the UI for approval.
   - Conditional steps (`if-grade-below`, `if-tests-pass`, etc.) branch the pipeline.
5. Full conversation transcripts for every agent invocation are written to SQLite in real time.

### 2.3 Output

After the pipeline completes, the output is handled according to the `output.mode` setting:
- **`pr`**: commits to a branch and opens a draft PR via the GitHub or Linear API.
- **`branch`**: commits and pushes the branch; the developer opens the PR manually.
- **`local`**: leaves changes in the worktree; the developer decides what to commit.

The worktree is then returned to the pool (or torn down if the pool is at capacity).

### 2.4 Grading

After output, the Self-Improvement Agent grades the run on the configured dimensions
(default: `spec_adherence`, `code_quality`, `test_coverage`). Each dimension is graded
independently with a letter grade. Grade history is written to SQLite.

### 2.5 Improvement Loop (optional)

If the grade for any dimension falls below its `trigger_rewrite_below` threshold, and the
configured trigger conditions are met (manual, every_n, schedule), the Self-Improvement Agent:
1. Reads the full session transcript from SQLite.
2. Optionally rewrites the relevant `.claude/skills/` file (`rewrite_skill` action).
3. Optionally re-queues the task (`retry_task` action).
4. Optionally notifies the developer in the UI (`notify_user` action).

Skill files modified by the Self-Improvement Agent are written to the developer's project
directory and are under version control. The developer reviews and commits them.

---

## 3. Repository Directory Structure

This is the proposed layout for Shopfloor's own source code (not a user's project).

```
shopfloor/
├── electron/                   # Electron main process
│   ├── main.ts                 # Entry point; creates BrowserWindow
│   ├── ipc/                    # IPC handlers (bridge to renderer)
│   ├── pipeline/               # Pipeline engine
│   │   ├── engine.ts
│   │   ├── steps/              # Step executors (invoke-model, run-shell, etc.)
│   │   └── providers/          # Provider adapters
│   │       ├── ollama.ts       # REST API adapter
│   │       ├── anthropic.ts    # Anthropic SDK adapter
│   │       ├── codex.ts        # PTY subprocess adapter
│   │       └── cursor.ts       # PTY subprocess adapter
│   ├── worktree/               # Worktree pool & port allocation
│   ├── improvement/            # Self-improvement agent
│   ├── integrations/           # GitHub, Linear
│   ├── store/                  # SQLite (better-sqlite3 or similar)
│   └── credentials/            # OS keychain (keytar / safeStorage)
│
├── src/                        # React renderer
│   ├── App.tsx
│   ├── components/
│   │   ├── PipelineBuilder/    # Visual pipeline builder
│   │   ├── ProjectHub/         # Sidebar + project switcher
│   │   ├── TaskQueue/          # Task queue view
│   │   └── GradeHistory/       # Improvement loop history
│   ├── hooks/
│   └── store/                  # UI state (Zustand or similar)
│
├── docs/
│   ├── ARCHITECTURE.md         # This file
│   ├── MAINTENANCE.md
│   └── adr/                    # Architecture Decision Records
│
├── scripts/                    # Build, release, CI scripts
│   ├── build.ts
│   └── release.ts
│
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
│
├── package.json
├── electron-builder.yml        # Electron packaging config
├── vite.config.ts              # Renderer bundler config
└── tsconfig.json
```

---

## 4. Technology Stack

| Layer                | Technology                                          | Rationale                                          |
|----------------------|-----------------------------------------------------|----------------------------------------------------|
| Runtime              | Electron (latest stable)                            | Cross-platform; Node.js for process management     |
| Frontend             | React + TypeScript                                  | Component ecosystem; type safety                   |
| IPC                  | Electron contextBridge / ipcRenderer + ipcMain      | Secure renderer ↔ main communication              |
| State / DB           | SQLite via `better-sqlite3`                         | Local-first; no server; fast synchronous reads     |
| YAML parsing         | `yaml` (round-trip mode)                            | Comment-preserving; bidirectional sync             |
| PTY process mgmt     | `node-pty`                                          | Full PTY for Codex CLI, Cursor CLI                 |
| Credential storage   | `keytar` / Electron `safeStorage`                   | OS keychain; never plaintext on disk               |
| Anthropic provider   | `@anthropic-ai/sdk` (official Node.js SDK)          | Structured responses; streaming support            |
| Ollama provider      | HTTP REST (`fetch` / `axios`)                       | Ollama exposes a local REST API                    |
| OCR (image fallback) | Tesseract (local)                                   | No cloud dependency for vision fallback            |
| Testing              | Vitest (unit/integration), Playwright (E2E)         | Fast; works with Vite; Electron E2E support        |
| Packaging            | `electron-builder`                                  | DMG, NSIS, AppImage; auto-updater support          |
| Distribution         | Electron auto-updater + `brew` + `winget` + binary  | Multiple install paths per spec                    |

---

## 5. `shopfloor.yaml` Position in the Architecture

`shopfloor.yaml` is a **user's project config file** — it lives in the developer's project
repository and is committed to source control. It is not part of Shopfloor's own source code.

Shopfloor reads `shopfloor.yaml` from the registered project directory and parses it into
an in-memory AST. That AST is the single source of truth at runtime — both the visual
pipeline builder and the YAML file writer operate against it.

The file is designed to be safe to commit: it contains no credentials (those live in the OS
keychain) and no machine-specific paths. Its `version` field enables future migration tooling.

Shopfloor's own configuration (`~/.shopfloor/config.yaml`) is separate and not committed
to any project. The hierarchy:

```
~/.shopfloor/config.yaml      ← global defaults (user's machine)
<repo>/shopfloor.yaml         ← project config (committed to source control)
<repo>/.shopfloor/state.db    ← runtime state (gitignored)
```

Project config overrides global defaults. Credentials are never in either config file.

---

## 6. Extension Points

Shopfloor is designed to be extended without modifying its core. The three extension surfaces
in v1 are:

### 6.1 Custom Agents

Declared in `shopfloor.yaml` under `agents:`. A custom agent is a named configuration that
wraps any supported provider with a custom system prompt and phase assignment. No code required.

```yaml
agents:
  - name: security-reviewer
    model: anthropic/claude-opus-5-5
    system_prompt: "You are a security-focused code reviewer..."
    phases: [review]
```

The agent is then available as a model option in any `invoke-model` step.

### 6.2 Custom Steps

Declared in `shopfloor.yaml` under a pipeline's `steps:` list. A custom step wraps a shell
script (or PowerShell script on Windows) with a typed input/output schema.

```yaml
steps:
  - type: custom
    name: open-storybook
    exec: scripts/open-storybook.sh
    inputs: [component_name]
    outputs: [screenshot_path]
    timeout_seconds: 30
```

Inputs are passed as environment variables; outputs are read from a JSON file written by the
script to `$SHOPFLOOR_OUTPUT_PATH`. The visual pipeline builder renders custom steps using
their declared schema.

### 6.3 Future Plugin System (v2)

v1 does not include a plugin marketplace or npm-loadable plugins. The extension contract
described above (custom agents + custom steps) is designed to be a stable foundation for a
future plugin system. See the roadmap for v2 plans.

---

## 7. ADR Index

| ADR | Decision |
|-----|----------|
| [ADR-001](adr/ADR-001-electron-react-desktop.md) | Electron + React as desktop runtime |
| [ADR-002](adr/ADR-002-local-first.md) | Local-first architecture |
| [ADR-003](adr/ADR-003-yaml-ui-sync.md) | Bidirectional YAML ↔ visual builder sync |
| [ADR-004](adr/ADR-004-hybrid-agent-execution.md) | Hybrid agent execution model |
| [ADR-005](adr/ADR-005-dynamic-port-isolation.md) | Dynamic port isolation for worktrees |
| [ADR-006](adr/ADR-006-grade-driven-improvement.md) | Grade-driven self-improvement loop |
