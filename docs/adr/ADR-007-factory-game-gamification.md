# ADR-007: Factory Game Gamification Layer

## Status

Accepted. Partly superseded on 2026-12-23: see [DESIGN.md](../DESIGN.md). The interface drops factory
vocabulary, buildings and bosses, uses plain engineering terms, and allows many concurrent runs.
On 2026-12-29 quests became tasks: every card on the board is a task, its column comes from its latest
run, and a person can place it (`src/main/tasks/task-status.ts`). Scores reward verified quality per cost.

## Context

Shopfloor's original UI (Sprints 1–4) was functional but sterile: a raw run-output terminal
stream, a plain task list, no planning surface, and no feedback loop. Developers using AI
agents heavily risk two failure modes — **skill atrophy** (over-delegating without
understanding what changed) and **slot-machine exhaustion** (mindlessly spinning runs without
a sense of progress or purpose).

The core gameplay loop the product wants to encourage is two-fold: the developer does real
work by assigning tasks to agents, and separately improves the efficiency of the system over
time. Neither half had a UI surface before Sprint 5.

Alternatives considered:

**Leaderboards / social competition**: Rejected outright. Shopfloor is local-first (ADR-002);
game state that depends on comparison against other users would require a server and would
contradict the no-cloud-sync stance. A cumulative XP counter, visible only to the developer, was
chosen instead of any ranking system.

**Quiz-style skill checks**: Considered for the "stay sharp" pillar, then rejected. A
multiple-choice quiz tests recall, not skill. The Mastery Challenge was designed instead as a
hands-on coding task derived from the actual git diff of a wave — closer to the model used by
boot.dev / Codecademy-style skill drills than a quiz.

**A new top-level entity for "pipeline run"**: Considered introducing a distinct `Wave` entity
with its own table. Rejected — a wave is not a new concept, it is a reframing of the existing
`Run` entity. Introducing a parallel entity would have meant keeping two records of the same
execution in sync. Instead, the existing `runs` table is extended, and a new `wave_steps` table
captures per-step telemetry that didn't exist before.

**One migration array for both database flavors**: The existing `getDatabase()` function used a
single `MIGRATIONS` array for both the per-project database and the global database. Sprint 5
needed to add tables that only make sense in one flavor or the other (`quests` are per-project;
`mastery_xp` is cross-project, since XP represents the developer's skill level, not a
project's). Continuing to share one migration array would have meant either tables appearing in
the wrong database, or complex per-table flavor flags. The migration system was split into
`PROJECT_MIGRATIONS` and `GLOBAL_MIGRATIONS`, with a shared `V1_STATEMENTS` constant so existing
databases of either flavor are unaffected.

## Decision

Shopfloor implements a **Factory Game UI layer** on top of the existing pipeline execution
model, built on a fixed vocabulary mapping:

| App Concept | Factory Concept |
|---|---|
| Project | Factory |
| Pipeline | Production line |
| Pipeline step | Machine / worker station |
| Task submission | Production order |
| Pipeline run | Wave (one production cycle) |
| Token usage | Power consumption (telemetry) |
| Agent persona | Named specialist worker |

Three pillars ship in this sprint (a fourth, Tech-Debt Boss Fights, is deferred — see
Consequences):

1. **Quest System** — a per-project Kanban board (Backlog / Active / Cleared) where high-level
   objectives, usually sourced from a PRD or spec, are tracked as production orders. Exactly one
   quest may be Active per project at a time; moving a second quest to Active automatically
   demotes the current one back to Backlog. Quests auto-clear to Cleared when every linked run
   succeeds. A quest can be linked to a task submission so that progress is tracked without
   extra developer bookkeeping.

2. **Mission HUD** — replaces the raw `RunOutput` terminal stream. Each pipeline step renders as
   a mission card showing status (Queued → Running → Complete / Failed / Blocked), a live power
   counter split into input/output tokens, and step duration. Cards are expandable to show the
   raw log without leaving the HUD. A Wave Summary overlay appears on completion with a
   per-machine power breakdown and a delta comparison against the immediately preceding wave for
   the same project + pipeline. An Optimize action on each card opens a recommendation panel
   (see below) and can navigate to the pipeline editor focused on that step.

3. **Mastery Challenges** — a lightweight internal "critic agent" pipeline that runs
   automatically after any wave that produced a non-empty `git diff HEAD~1`. It sends the diff
   to the project's configured provider, which returns a structured hands-on coding challenge
   (context snippet, a skeleton the developer completes, and an optional automated acceptance
   test). The challenge is a blocking interstitial the developer must complete or dismiss before
   the workspace re-activates; completing it awards Mastery XP, visible as a cumulative counter
   in the sidebar footer. If no provider is online, or the diff is empty, the challenge is
   silently skipped for that wave — this is not treated as an error.

**Token capture** extends `AgentMessage` (`src/shared/provider-types.ts`) with optional
`inputTokens?` / `outputTokens?` fields. Each provider's `execute()` populates these when the
underlying API exposes them (Anthropic's response, Ollama's `prompt_eval_count` /
`eval_count` on the final streamed line). Providers that cannot expose token counts (PTY-based
CLI tools) leave them `null`; the HUD renders `—` for those cells rather than a misleading zero.

**New modules**, all under `src/main/game/`:
- `quest-service.ts` — quest CRUD, status transitions, auto-clear-on-success
- `wave-service.ts` — writes `wave_steps` rows on step start/complete/fail
- `recommendation-engine.ts` — a pure function (`WaveStep[] + pipeline config → Recommendation[]`)
  implementing three rules: model-tier swap, output caching (low prompt-token variance), and
  context-window reduction (low output/context ratio). Runs as a post-wave background job once
  3+ waves of history exist for a step.
- `critic-agent.ts` — the Mastery Challenge generator described above

**Database split** (extends ADR-002's local-first model): per-project tables are `quests`,
`quest_runs`, `wave_steps`, `recommendations`; the global, cross-project table is `mastery_xp`
(plus `mastery_challenges`, which records which challenge belongs to which run and project).
Quest data is per-factory; Mastery XP is the developer's cross-factory skill level, so it lives
in the database the developer, not any single project, owns.

## Consequences

- **Pillar 4 (Tech-Debt Boss Fights) is explicitly deferred.** It depends on static analysis /
  linting tooling that does not yet exist in the pipeline. This is a scope boundary, not an
  oversight — it is tracked as remaining work, not abandoned.

- **The Power/XP mechanics are provider-dependent.** Token counts are only as good as what the
  underlying provider's API exposes. A provider that cannot report token usage degrades
  gracefully to `—` rather than a fabricated number — this was a deliberate choice to avoid
  misleading the developer about actual cost.

- **The recommendation engine needs history to activate.** Its three rules all require 3+ prior
  waves for the same step before they can fire. A freshly configured pipeline will not see
  optimization suggestions until it has been run a few times — this is intentional (there is no
  reliable signal before then) but means the feature is silent for new projects.

- **The Critic Agent consumes the developer's configured model budget.** Every wave that
  produces a diff triggers an extra provider call. For providers billed per token, this is a
  real (if typically small) additional cost per wave with code changes.

- **The migration split is a one-way architectural commitment.** Any future per-project-only or
  global-only table must declare its flavor explicitly; the days of one shared migration array
  are over. This is considered a net improvement in schema clarity, not a constraint.

- **Local-first is preserved.** No new network calls were introduced beyond the existing
  provider calls (Ollama/Anthropic/PTY tools) already permitted under ADR-002. XP, quests, and
  recommendations are stored exclusively in the local SQLite databases and never leave the
  developer's machine.
