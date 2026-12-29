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

    subgraph ExecPTY["Provider Layer — Command-line tools"]
        CD[Codex CLI]
        GB[Grok Build]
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
  command-line tools (Codex, Grok Build), which run as separate programs.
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
   - `invoke-model` steps route to the appropriate provider adapter. What an agent may
     do there is in [ADR-016](adr/ADR-016-agent-permissions.md).
   - `run-shell`, `run-tests`, and other tool steps run in the worktree environment.
   - `human-gate` steps pause execution and surface a diff/preview in the UI for approval.
   - Conditional steps (`if-grade-below`, `if-tests-pass`, etc.) branch the pipeline.
5. Full conversation transcripts for every agent invocation are written to SQLite in real time.

### 2.3 Output

After the pipeline completes, the output is handled according to the `output.mode` setting:
- **`pr`**: commits to a branch and opens a draft PR via the GitHub or Linear API.
- **`branch`**: commits and pushes the branch; the developer opens the PR manually.
- **`local`**: leaves changes in the worktree; the developer decides what to commit.

A run that changed no file makes no branch, and the app says that nothing changed.

A run that fails, is rejected at a gate or is stopped by the developer keeps its work so far as a
commit on its own local branch. It is never pushed. If the work can't be committed, its folder is
kept instead and the run's error names it.

The worktree is then removed.

### 2.4 Grading

After output, the Self-Improvement Agent grades the run on the configured dimensions
(default: `spec_adherence`, `code_quality`, `test_coverage`). Each dimension is graded
independently with a letter grade. Grade history is written to SQLite.

### 2.5 Improvement Loop (optional)

If the grade for any dimension falls below its `trigger_rewrite_below` threshold, and the
configured trigger conditions are met (manual, every_n, schedule), the Self-Improvement Agent:
1. Reads the full session transcript from SQLite.
2. Optionally proposes a better `.claude/skills/` file, which a person accepts (`rewrite_skill` action).
3. Optionally runs the task once more, with the accepted skill (`retry_task` action).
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
│   │       ├── codex.ts        # `codex exec` adapter
│   │       └── grok-provider.ts # Grok Build, a separate program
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
| PTY process mgmt     | `node-pty`                                          | The developer's own terminal in the app            |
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

Declared in `shopfloor.yaml` as a pipeline step. A custom step runs any command, on any system.

```yaml
steps:
  - type: custom
    name: check-wiring
    exec: node scripts/check-wiring.mjs
    timeout: 30 # seconds
```

**Items.** A step receives items from the steps before it and returns items to the steps after it
([ADR-015](adr/ADR-015-items-between-steps.md)). Two environment variables name the files:

| Variable | File |
|---|---|
| `SHOPFLOOR_INPUT_ITEMS_PATH` | The items received. Always there; `{}` when there are none. |
| `SHOPFLOOR_OUTPUT_ITEMS_PATH` | Where the command may write the items it returns. |

Both hold a JSON object with a list of items for each port:

```json
{ "in": [{ "type": "finding", "value": { "title": "R1 is not connected", "severity": "high" } }] }
```

- In a plain list of steps, the ports are called `in` and `out`. In a flowchart they are the ids of
  the node's own ports.
- `type` can be left out of a returned item, which then gets the port's type.
- `value` can be any JSON for a type you name yourself. Shopfloor's own types have a checked format
  ([the list](tools/how-tools-work.md#what-passes-between-tools)), and a wrong item fails the step.
  `version` says which version of the format the item has, and can be left out.
- The first step also gets the run's task, as a `task` item. Items attached to it in a returned `task`
  item with the same `id` are kept with the task on the Board.
- A port that is left out returns nothing. An unknown port or a type that doesn't fit fails the step.
- A command that writes no file returns what it printed, as one text item.
- A command that fails can still return items. They go to the fallback or loop step, so a check can
  exit with an error and report what it found.
- Large data stays in a file in the project folder, with its path in the item, such as
  `"file": { "path": "captures/login.pcap" }`.

An agent step returns items too: give its output a type, such as `finding`, and the agent is told the
format, checked, and asked to correct what is wrong up to two times. An output of the type `text` gets its
reply.

**Tools.** `shopfloor tool <name> <action>` runs a tool that is built into Shopfloor, and works in every
command step, also from the installed app ([ADR-018](adr/ADR-018-tool-command.md)).

An agent step can only use the actions it names. Each use is kept with the step, and an action that needs
approval waits for a person:

```yaml
- type: invoke-model
  name: plan
  model: anthropic/claude-sonnet-5-5
  tools: [work-board-and-backlog/check-ready]
```

`run-shell` and `run-tests` steps get the same two variables.

```js
import { readFileSync, writeFileSync } from 'node:fs'

const { in: notes = [] } = JSON.parse(readFileSync(process.env.SHOPFLOOR_INPUT_ITEMS_PATH, 'utf8'))
const findings = notes.flatMap((item) => check(item.value)) // [{ title, severity }]
writeFileSync(
  process.env.SHOPFLOOR_OUTPUT_ITEMS_PATH,
  JSON.stringify({ out: findings.map((value) => ({ type: 'finding', value })) })
)
if (findings.length > 0) process.exitCode = 1
```

**Settings.** `inputs` names environment variables the command uses. `outputs` is the older way to
record named values: the command writes them as JSON to `$SHOPFLOOR_OUTPUTS_PATH`. They are not
passed to the next step; use items for that.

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
| [ADR-007](adr/ADR-007-factory-game-gamification.md) | Factory Game gamification layer |

---

## 8. Factory Game Subsystem (Sprint 5)

Sprint 5 added a gamification layer on top of the existing pipeline/run model (see
[ADR-007](adr/ADR-007-factory-game-gamification.md) for the full rationale). It introduces no
new execution model — every concept is a reframing or extension of what sections 1–3 already
describe.

### 8.1 New main-process modules — `src/main/game/`

| Module | Responsibility |
|---|---|
| `quest-service.ts` | Quest CRUD, status transitions (Backlog / Active / Cleared), max-one-Active enforcement, auto-clear when all linked runs succeed |
| `wave-service.ts` | Writes `wave_steps` rows on step start/complete/fail; computes per-run and per-wave power totals and the delta against the previous wave |
| `recommendation-engine.ts` | Pure function — `WaveStep[] + pipeline config → Recommendation[]`. Three rules: model-tier swap, output caching, context-window reduction. Requires 3+ prior waves for a step before it can fire |
| `run-exercise.ts` | Writes an optional exercise about what a run changed, when the person opens it. The run's diff goes to the model of its pipeline, and the check it writes is only kept if it accepts the solution and refuses the starting code |

### 8.2 Database additions (migration version 2)

The single shared `MIGRATIONS` array used by `getDatabase()` was split into
`PROJECT_MIGRATIONS` and `GLOBAL_MIGRATIONS` (sharing a `V1_STATEMENTS` constant so existing
databases of either flavor are unaffected). New tables:

- **Per-project DB** (`<projectPath>/.shopfloor/state.db`): `quests`, `quest_runs`, `wave_steps`,
  `recommendations`
- **Global DB** (`userData/shopfloor.db`): `mastery_challenges`, `mastery_xp`

Quests became tasks in project migration 22, and nothing reads `quests` or `quest_runs` any more. Mastery XP is the developer's cross-factory skill
level, so it lives in the global database rather than any single project's.

### 8.3 Renderer additions

| Component | Replaces / extends |
|---|---|
| `MissionHUD` | Replaces `RunOutput` entirely. Subscribes to the existing `RUN_STEP_STARTED` / `RUN_STEP_COMPLETED` / `RUN_MESSAGE` / `RUN_COMPLETED` / `RUN_FAILED` IPC events — no changes to the event contract — plus the new `waves:get-steps` channel for historical step data |
| `WaveSummary` | New overlay rendered by `MissionHUD` on `RUN_COMPLETED`: power totals, per-machine breakdown, delta vs. previous wave |
| `QuestBoard` (+ Sidebar indicator) | New per-project route (`/projects/:id/quests`) and a compact sidebar progress indicator for the Active quest |
| `Exercise`, `Exercises` | The optional exercise of a run, opened from that run, and the list of all of them |

### 8.4 Token capture

`AgentMessage` (`src/shared/provider-types.ts`) gained optional `inputTokens?` / `outputTokens?`
fields. Each provider's `execute()` populates them when its underlying API exposes them
(Anthropic's response; Ollama's `prompt_eval_count` / `eval_count` on the final streamed chat
line). Providers that cannot expose token counts leave them `null` — the HUD renders `—` rather
than fabricating a number.

### 8.5 Deferred

Pillar 4 of the original gamification concept, "Tech-Debt Boss Fights," was built and later replaced
by the plain Tech debt page (`src/main/tech-debt/`). It runs the project's own linters after each
finished run, or when asked, and keeps the problems and the count of every check. A linter that
cannot run shows as failed: its old problems stay, and the check is no point in the trend.
