import Database from 'better-sqlite3'
import { mkdirSync } from 'fs'
import { dirname } from 'path'

// ---------------------------------------------------------------------------
// Schema migrations — split by DB flavor
// ---------------------------------------------------------------------------

// Version 1 statements are identical in both flavors to avoid breaking existing
// open databases. The global DB historically got all tables (including tasks/runs
// it doesn't use); the per-project DB got all tables (including projects it
// doesn't use). That mismatch is not cleaned up here — only v2 diverges.
const V1_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    path TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id),
    title TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id),
    status TEXT NOT NULL DEFAULT 'pending',
    branch_name TEXT,
    branch_url TEXT,
    started_at INTEGER,
    completed_at INTEGER,
    error TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS worktree_sessions (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(id),
    project_id TEXT NOT NULL REFERENCES projects(id),
    path TEXT NOT NULL,
    branch TEXT NOT NULL,
    port_assignments TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'active',
    started_at INTEGER NOT NULL,
    completed_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS agent_messages (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(id),
    step_name TEXT NOT NULL,
    role TEXT NOT NULL,
    type TEXT NOT NULL,
    content TEXT NOT NULL,
    timestamp INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`
]

const PROJECT_MIGRATIONS: Array<{ version: number; statements: string[] }> = [
  {
    version: 1,
    statements: V1_STATEMENTS
  },
  {
    version: 2,
    statements: [
      // wave_steps: one row per pipeline step per run (power telemetry)
      `CREATE TABLE IF NOT EXISTS wave_steps (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        step_name TEXT NOT NULL,
        step_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued',
        input_tokens INTEGER,
        output_tokens INTEGER,
        duration_ms INTEGER,
        started_at INTEGER,
        completed_at INTEGER
      )`,
      `CREATE INDEX IF NOT EXISTS idx_wave_steps_run_id ON wave_steps(run_id)`,

      // quests: per-project production orders
      `CREATE TABLE IF NOT EXISTS quests (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        source TEXT,
        criteria TEXT,
        status TEXT NOT NULL DEFAULT 'backlog',
        xp_reward INTEGER NOT NULL DEFAULT 100,
        created_at INTEGER NOT NULL,
        completed_at INTEGER
      )`,
      `CREATE INDEX IF NOT EXISTS idx_quests_project_id ON quests(project_id)`,
      `CREATE INDEX IF NOT EXISTS idx_quests_status ON quests(status)`,

      // quest_runs: many-to-many join between quests and runs
      `CREATE TABLE IF NOT EXISTS quest_runs (
        quest_id TEXT NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        PRIMARY KEY (quest_id, run_id)
      )`,

      // recommendations: optimization suggestions per step
      `CREATE TABLE IF NOT EXISTS recommendations (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        step_name TEXT NOT NULL,
        suggestion_type TEXT NOT NULL,
        suggestion_json TEXT NOT NULL,
        seen INTEGER NOT NULL DEFAULT 0,
        dismissed_at INTEGER,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_recommendations_project ON recommendations(project_id, dismissed_at)`
    ]
  },
  {
    version: 3,
    statements: [
      // grade_results: one row per (run, dimension) self-improvement-loop grading result
      `CREATE TABLE IF NOT EXISTS grade_results (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        dimension TEXT NOT NULL,
        grade TEXT NOT NULL,
        rationale TEXT NOT NULL,
        trigger_action TEXT,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_grade_results_run_id ON grade_results(run_id)`,
      `CREATE INDEX IF NOT EXISTS idx_grade_results_dimension ON grade_results(dimension)`,

      // task_images: metadata for images attached to a task at submission time.
      // Image bytes live on disk (decoded from the renderer's dataUrl); only the
      // path is stored here, never inline base64.
      `CREATE TABLE IF NOT EXISTS task_images (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        filename TEXT NOT NULL,
        file_path TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_task_images_task_id ON task_images(task_id)`
    ]
  },
  {
    version: 4,
    statements: [
      // Image-bearing MCP tool-call results (e.g. a Playwright MCP screenshot) need
      // somewhere to carry their images alongside the existing text-only `content`
      // column — stored as a JSON array of {name, filePath} (never inline base64,
      // see step-output-images.ts), nullable since almost all messages have none.
      `ALTER TABLE agent_messages ADD COLUMN images TEXT`
    ]
  },
  {
    version: 5,
    statements: [
      // improvement_state: one row per project, tracking the trigger orchestrator's
      // bookkeeping for automatic (non-manual) grading — how many runs have
      // completed since the last automatic grade (for every_n) and when the last
      // automatic grade happened (for backoff.min_interval_minutes).
      `CREATE TABLE IF NOT EXISTS improvement_state (
        project_id TEXT PRIMARY KEY,
        runs_since_grade INTEGER NOT NULL DEFAULT 0,
        last_auto_grade_at INTEGER
      )`,

      // notifications: pending notify_user trigger-action records, surfaced in the
      // UI with no other automatic side effect.
      `CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        dimension TEXT NOT NULL,
        grade TEXT NOT NULL,
        suggested_action TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        dismissed_at INTEGER
      )`,
      `CREATE INDEX IF NOT EXISTS idx_notifications_project ON notifications(project_id, dismissed_at)`
    ]
  },
  {
    version: 6,
    statements: [
      // A task created from "fetch issue -> create task" retains a reference
      // back to the source GitHub issue, so PR creation can close it automatically.
      `ALTER TABLE tasks ADD COLUMN source_issue_number INTEGER`,
      `ALTER TABLE tasks ADD COLUMN source_issue_url TEXT`
    ]
  },
  {
    version: 7,
    statements: [
      // bosses: Tech-Debt Boss Fights (#24). One row per deterministic finding
      // cluster (same file + rule) from the project's static analysis findings
      // (#18). No project_id column — like quests/wave_steps, this is a
      // per-project database, so the project is implicit.
      `CREATE TABLE IF NOT EXISTS bosses (
        id TEXT PRIMARY KEY,
        finding_key TEXT NOT NULL UNIQUE,
        file TEXT NOT NULL,
        rule TEXT NOT NULL,
        severity TEXT NOT NULL,
        sample_line INTEGER NOT NULL,
        finding_count INTEGER NOT NULL,
        max_hp INTEGER NOT NULL,
        current_hp INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        created_at INTEGER NOT NULL,
        defeated_at INTEGER
      )`,
      `CREATE INDEX IF NOT EXISTS idx_bosses_status ON bosses(status)`
    ]
  },
  {
    version: 8,
    statements: [
      // rule_overrides: one row per rule-override event (M1-06) — recorded when
      // an *overridable* rule's gate is bypassed on a run. Locked rules can
      // never produce a row here (Phase D's enforcement must refuse the
      // bypass before this is ever called); a recommended rule's failure only
      // ever surfaces a warning and likewise never reaches this table. `reason`
      // is NOT NULL as a schema-level safety net only — rejecting an empty
      // string is Phase D's job to do before insert, not this table's.
      `CREATE TABLE IF NOT EXISTS rule_overrides (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        node_id TEXT NOT NULL,
        rule_id TEXT NOT NULL,
        overridden_by TEXT NOT NULL DEFAULT 'human',
        reason TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_rule_overrides_run_id ON rule_overrides(run_id)`,
      `CREATE INDEX IF NOT EXISTS idx_rule_overrides_rule_id ON rule_overrides(rule_id)`
    ]
  },
  {
    version: 9,
    statements: [
      // library_item_copies (M2-02): a project-local, independently editable
      // copy of a global library item (skill/rule/prompt/persona/tool — see
      // GLOBAL_MIGRATIONS v4's library_items). There is no SQL foreign key to
      // the global DB — it's a physically separate database file — so
      // origin_item_id/origin_version are plain denormalized references,
      // the same convention mastery_xp/boss_xp already use for project_id.
      // `kind`/`name` are duplicated from the origin at copy time so this
      // table is self-sufficient for listing/filtering even if the global
      // item is later renamed or deleted. `is_dirty` is tracked explicitly
      // (not derived from a content diff) — see library-service.ts for why.
      `CREATE TABLE IF NOT EXISTS library_item_copies (
        id TEXT PRIMARY KEY,
        origin_item_id TEXT NOT NULL,
        origin_version INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('skill', 'rule', 'prompt', 'persona', 'tool')),
        name TEXT NOT NULL,
        content TEXT NOT NULL,
        is_dirty INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_library_item_copies_origin ON library_item_copies(origin_item_id)`,
      `CREATE INDEX IF NOT EXISTS idx_library_item_copies_kind ON library_item_copies(kind)`
    ]
  },
  {
    version: 10,
    statements: [
      // run_file_touches (M3-01): one row per file a run has touched, for the
      // "which other in-flight runs have touched this file" overlap check
      // M3-02's enforcement logic will need. Per-project DB, same tier as
      // runs/rule_overrides — no project_id column, same convention. No FK
      // uniqueness on (run_id, file_path): a run may legitimately touch the
      // same file more than once (e.g. re-edited across retries), and this
      // table is an append-only log, not a current-state snapshot.
      `CREATE TABLE IF NOT EXISTS run_file_touches (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        file_path TEXT NOT NULL,
        touched_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_run_file_touches_file_path ON run_file_touches(file_path)`,
      `CREATE INDEX IF NOT EXISTS idx_run_file_touches_run_id ON run_file_touches(run_id)`

      // Run-limit setting (M3-01) deliberately has no new column/table here —
      // it's stored in the existing per-project `settings` key/value table
      // (see run-concurrency-service.ts), the same convention
      // tooling-resolver.ts already uses for tech_debt_tooling. `'queued'` as
      // a run status (M3-01) likewise needs no schema change: runs.status is
      // a free-form TEXT column with no CHECK constraint and no exhaustive
      // TS switch found over its values (checked runner.ts, wave-service.ts,
      // quest-service.ts, graph-runner/critic-agent/grading-engine tests) —
      // 'queued' composes alongside the existing 'pending' | 'running' |
      // 'success' | 'failed' values used today.
    ]
  },
  {
    version: 11,
    statements: [
      // run_pauses (M3-07b): a persisted record of a run's pause at any stop
      // gate (human-gate/judgment-call/manual-takeover/file-overlap/etc —
      // see shared/ipc-types.ts's StopGateKind), so the Hub can surface
      // "needs you" runs across app restarts instead of relying solely on
      // runner.ts's in-memory `pendingGates` Map, which is lost on restart
      // and can't be queried by project. One row per pause (a step may pause
      // more than once across retries); `resolved_at IS NULL` means the
      // pause is still active — the same open-ended-row idiom as
      // `worktree_sessions.completed_at`. `gate_kind` is TEXT with no CHECK
      // constraint, deliberately: StopGateKind is extended by name elsewhere
      // in this codebase (M3-02 added 'file-overlap' without a schema
      // change) and this table shouldn't need a migration every time a new
      // gate kind is added — same precedent as `runs.status` going
      // unconstrained (see v10's note above). `context_json` holds whatever
      // extra payload `pauseForStopGate` was called with (e.g. `filePath`
      // for 'file-overlap', `nodeId` for 'manual-takeover') as an opaque
      // JSON blob — this table doesn't need to know its shape, only to
      // round-trip it for display. Storage only: nothing in this migration
      // writes to this table yet — that's the following backend-engineer
      // phase's job (wiring `pauseForStopGate`/`resolveGate`).
      `CREATE TABLE IF NOT EXISTS run_pauses (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        step_name TEXT NOT NULL,
        gate_kind TEXT NOT NULL,
        context_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        resolved_at INTEGER
      )`,
      `CREATE INDEX IF NOT EXISTS idx_run_pauses_run_id ON run_pauses(run_id)`,
      // Partial index on the one predicate the Hub's "active pauses for a
      // project" query filters on (resolved_at IS NULL) — the join through
      // tasks for project scoping (same pattern as countActiveRunsForProject
      // in run-concurrency-service.ts) still needs run_id, which the
      // unfiltered index above covers.
      `CREATE INDEX IF NOT EXISTS idx_run_pauses_active ON run_pauses(resolved_at) WHERE resolved_at IS NULL`
    ]
  },
  {
    version: 12,
    statements: [
      // dev_server_sessions (M4-01): one row per started dev-server process
      // for a worktree (`environment.start`, see shared/pipeline-types.ts),
      // tracking its lifecycle independently of `worktree_sessions` (which
      // tracks the worktree itself, not a long-running process inside it —
      // a worktree can outlive several dev-server start/stop cycles, e.g.
      // after a crash-and-restart, so this is a separate table rather than
      // new columns on worktree_sessions). One worktree may have at most one
      // *active* (non-stopped/crashed) dev server at a time, but the table
      // itself is an append-only history, same idiom as `run_pauses` —
      // `stopped_at IS NULL` means still tracked as live.
      //
      // `pid` is the OS process id only — storage only, never a live handle
      // (handles aren't serializable and aren't this table's job; the
      // spawning process, built in M4-06, owns the actual ChildProcess).
      // `port_assignments` duplicates the JSON-blob-of-ports convention
      // `worktree_sessions.port_assignments` already uses, since a dev
      // server's ports aren't necessarily the full set assigned to the
      // worktree (e.g. `environment.ports` may list ports unrelated to the
      // dev server itself).
      `CREATE TABLE IF NOT EXISTS dev_server_sessions (
        id TEXT PRIMARY KEY,
        worktree_session_id TEXT NOT NULL REFERENCES worktree_sessions(id) ON DELETE CASCADE,
        pid INTEGER,
        port_assignments TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'stopped' CHECK (status IN ('stopped', 'starting', 'running', 'crashed')),
        started_at INTEGER,
        stopped_at INTEGER
      )`,
      `CREATE INDEX IF NOT EXISTS idx_dev_server_sessions_worktree ON dev_server_sessions(worktree_session_id)`,
      // Partial index on the one predicate M4-06's "is this worktree's dev
      // server already running" check will filter on — same pattern as
      // `idx_run_pauses_active` above.
      `CREATE INDEX IF NOT EXISTS idx_dev_server_sessions_active ON dev_server_sessions(worktree_session_id) WHERE stopped_at IS NULL`
    ]
  },
  {
    version: 13,
    statements: [
      // M5-01: the two "rework" signals that have nowhere to live today.
      // (The third, `retry_task`, already exists as
      // `grade_results.trigger_action = 'retry_task'` — see grading-engine.ts
      // `recordTriggerAction`.) This migration only adds storage; nothing
      // writes to any of it yet — that's a later backend-engineer phase's job
      // (runner.ts's `resolveGate`/`if-grade-below` branch, and the future
      // PR-review IPC path), deliberately not touched here. See
      // rework-signals.ts's `getHadRework` for how these are rolled up.

      // Signal A (human-gate half): `run_pauses` (v11) already records that a
      // human-gate pause happened, but not what the developer decided.
      // Nullable because not every gate kind has an approve/reject decision
      // (e.g. 'file-overlap' doesn't) — only 'human-gate' (and, loosely,
      // other approve/reject/human-resolved gates) will ever populate this.
      // TODO(backend-engineer, later phase): `runner.ts`'s `resolveGate`
      // should write the resolving `decision` here (e.g.
      // `UPDATE run_pauses SET decision = ? WHERE run_id = ? AND step_name = ?
      // AND resolved_at IS NOT NULL ORDER BY resolved_at DESC LIMIT 1`, or a
      // dedicated helper next to `recordPauseResolved` in
      // run-concurrency-service.ts) at the same point it currently calls
      // `recordPauseResolved`.
      `ALTER TABLE run_pauses ADD COLUMN decision TEXT`,

      // Signal A (PR-review half): a PR review requesting changes is a
      // GitHub-side event with no existing local row at all for "this PR was
      // reviewed and changes were requested against this run" — a new table
      // keyed by run_id, since a run's PR can be reviewed more than once
      // (append-only log, same idiom as `run_file_touches`), not a single
      // current-state column.
      // TODO(backend-engineer, later phase): the future PR-review IPC path
      // (github.ts / handlers.ts) should INSERT a row here when GitHub
      // reports a "changes requested" review against the run's PR.
      `CREATE TABLE IF NOT EXISTS pr_review_events (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        decision TEXT NOT NULL CHECK (decision IN ('changes_requested', 'approved')),
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_pr_review_events_run_id ON pr_review_events(run_id)`,

      // Signal B: which branch (`then_pipeline` vs `else_pipeline`) an
      // `if-grade-below` step routed a run to. 'then' means the grade
      // crossed below the configured threshold and the run was routed to the
      // remediation/failure branch (`then_pipeline`) — that's the rework
      // signal; 'else' means the grade held and the run took the normal
      // success branch (`else_pipeline`). One row per `if-grade-below` step
      // evaluation (a run can have more than one such step, or retry
      // through the same one more than once).
      // TODO(backend-engineer, later phase — M5-03): `runner.ts`'s
      // `if-grade-below` branch (around `branchName = evaluateCondition(...)
      // ? ifStep.then_pipeline : ifStep.else_pipeline`) should INSERT a row
      // here recording which side was taken.
      `CREATE TABLE IF NOT EXISTS if_grade_branch_routes (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        step_name TEXT NOT NULL,
        dimension TEXT NOT NULL,
        branch TEXT NOT NULL CHECK (branch IN ('then', 'else')),
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_if_grade_branch_routes_run_id ON if_grade_branch_routes(run_id)`
    ]
  },
  {
    version: 14,
    statements: [
      // M5-02 (schema only — the backend-engineer who implements the write/
      // read logic comes after the database-developer phase): merge-commit
      // attribution + "held after merge" status. Nothing writes to either
      // table yet.

      // run_merges: one row per merged run, written once at merge time.
      // PRIMARY KEY on run_id (not a surrogate id) because this is
      // deliberately a current-state fact, not an append-only log — a run
      // merges at most once.
      // TODO(backend-engineer, later phase): github.ts's merge-PR call site
      // should INSERT here with the real merge SHA once the merge succeeds.
      `CREATE TABLE IF NOT EXISTS run_merges (
        run_id TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
        merge_commit_sha TEXT NOT NULL,
        merged_at INTEGER NOT NULL
      )`,

      // held_after_merge_flags: "held after merge" is not a boolean — spec
      // AC #3 requires distinguishing (a) never flagged [no row], (b) a
      // manual flag (source='manual', status='active' — the developer
      // directly says "this was reverted/fixed later", no confirm step),
      // (c) a git-blame-derived suggestion awaiting developer action
      // (source='suggested', status='pending'), (d) a suggestion the
      // developer confirmed (status='confirmed'), and (e) a suggestion the
      // developer rejected (status='rejected' — kept for audit trail, never
      // deleted, but MUST be excluded from every read path that computes
      // "held" metrics; a rejected suggestion must never silently count).
      // UNIQUE(run_id, source) because a run can have at most one manual
      // flag and at most one suggested flag (the two are distinct paths per
      // spec, so both may coexist on the same run, but each path is
      // single-valued).
      // TODO(backend-engineer, later phase): write call-sites are
      // (1) a manual-flag IPC handler inserting source='manual',
      // status='active'; (2) a git-blame job inserting source='suggested',
      // status='pending'; (3) confirm/reject IPC handlers updating that
      // row's status to 'confirmed'/'rejected' + resolved_at. Every metrics
      // read path must filter `status IN ('active', 'confirmed')` — never
      // 'pending' (not yet confirmed) and never 'rejected' (discarded).
      `CREATE TABLE IF NOT EXISTS held_after_merge_flags (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        source TEXT NOT NULL CHECK (source IN ('manual', 'suggested')),
        status TEXT NOT NULL CHECK (status IN ('active', 'pending', 'confirmed', 'rejected')),
        rationale TEXT,
        created_at INTEGER NOT NULL,
        resolved_at INTEGER,
        UNIQUE (run_id, source)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_held_after_merge_flags_run_id ON held_after_merge_flags(run_id)`,
      // Partial index for the "suggestions still awaiting developer action"
      // filter the confirm/reject UI will need — same idiom as
      // `idx_run_pauses_active`.
      `CREATE INDEX IF NOT EXISTS idx_held_after_merge_flags_pending ON held_after_merge_flags(run_id) WHERE status = 'pending'`
    ]
  },
  {
    version: 15,
    statements: [
      // M5-10 (schema only — logic comes after the database-developer
      // phase): the `rewrite_skill` approval gate. Crossing
      // `trigger_rewrite_below` with `rewrite_skill` in `on_trigger` must
      // create a pending proposal, never an immediate file write — this
      // table is that queue. Modeled on `notifications` (v5) as precedent
      // for the "pending, needs developer action" shape, plus the old/new
      // content + rationale fields notifications doesn't need.
      // `project_id` is included (unlike most per-project-DB tables, see
      // v10's note on why most don't need it) because `notifications` (v5)
      // already carries the same column on this same per-project DB as
      // explicit precedent, and the handoff calls for it explicitly.
      // TODO(backend-engineer, later phase): trigger-orchestrator.ts's
      // `rewrite_skill` trigger-action handling should INSERT a 'pending' row
      // here instead of writing the file directly. The approval-gate UI's
      // approve/reject handlers should (approve) write `new_content` to
      // `target_path` and then set status='approved', or (reject) only set
      // status='rejected' — discarding without writing anything. Resolving
      // `target_path` and refusing to create a proposal whose target is a
      // locked rule/gate file ("fails loudly at proposal creation") is also
      // that phase's job, not this table's — this table only stores the
      // already-resolved path and status.
      `CREATE TABLE IF NOT EXISTS rewrite_skill_proposals (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        dimension TEXT NOT NULL,
        target_path TEXT NOT NULL,
        old_content TEXT,
        new_content TEXT NOT NULL,
        rationale TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        created_at INTEGER NOT NULL,
        resolved_at INTEGER
      )`,
      `CREATE INDEX IF NOT EXISTS idx_rewrite_skill_proposals_project ON rewrite_skill_proposals(project_id)`,
      // Partial index for the "pending proposals awaiting developer action"
      // filter the approval-gate UI will need — same idiom as
      // `idx_run_pauses_active` / `idx_held_after_merge_flags_pending`.
      `CREATE INDEX IF NOT EXISTS idx_rewrite_skill_proposals_pending ON rewrite_skill_proposals(project_id) WHERE status = 'pending'`
    ]
  },
  {
    version: 16,
    statements: [
      // Phase 1 (schema only — two unrelated gaps found during M5-03 and
      // M5-09's review, bundled into one database-developer pass per the
      // Phase 0 convention of assigning the next sequential version once).

      // 1. `runs.pipeline_name` (M5-03 follow-up): the pipeline a run
      // executed, written once at run-start time. Nullable because
      // historical rows (pre-migration) never had it, and because not every
      // run necessarily originates from a named pipeline.
      // TODO(backend-engineer, later phase): runner.ts's `submitRun`/
      // `executePipeline` (the `pipelineName` parameter already exists on
      // both — it's just never persisted) should INSERT/UPDATE this column
      // on the `runs` row at run-start. metrics-service.ts's pipeline-scoped
      // queries should swap their current project-wide proxy for a real
      // `WHERE pipeline_name = ?` once this lands.
      `ALTER TABLE runs ADD COLUMN pipeline_name TEXT`,

      // 2. `tasks.is_evaluation` (M5-09 follow-up): replaces the
      // `EVALUATION_TASK_TITLE_PREFIX` string-marker convention
      // evaluation-service.ts currently uses to mark a synthetic evaluation
      // task. NOT NULL DEFAULT 0 so every existing and future row has an
      // explicit value with no NULL-handling burden on readers. This column
      // is about Hub/Board visibility of the task row only — it is NOT the
      // same thing as `PipelineContext.isEvaluation` (the in-memory flag
      // M5-09 added to gate branch-output/quest-XP/trigger-orchestrator side
      // effects), which is a separate, already-correct mechanism and must
      // not be touched or conflated with this column.
      // Backend-engineer follow-up (done): evaluation-service.ts now sets
      // is_evaluation = 1 when creating the synthetic evaluation task, and
      // handlers.ts's `tasks:list` handler filters `WHERE is_evaluation = 0`.
      // The old `EVALUATION_TASK_TITLE_PREFIX` title-marker convention has
      // been fully removed — no code reads or writes it anymore.
      `ALTER TABLE tasks ADD COLUMN is_evaluation INTEGER NOT NULL DEFAULT 0`
    ]
  }
]

const GLOBAL_MIGRATIONS: Array<{ version: number; statements: string[] }> = [
  {
    version: 1,
    statements: V1_STATEMENTS
  },
  {
    version: 2,
    statements: [
      // mastery_challenges: one per wave that produced code changes
      `CREATE TABLE IF NOT EXISTS mastery_challenges (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        challenge_type TEXT NOT NULL,
        title TEXT NOT NULL,
        context_snippet TEXT NOT NULL,
        skeleton_code TEXT NOT NULL,
        acceptance_test TEXT,
        xp_reward INTEGER NOT NULL DEFAULT 100,
        completed INTEGER NOT NULL DEFAULT 0,
        dismissed_at INTEGER,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mastery_challenges_run ON mastery_challenges(run_id)`,
      `CREATE INDEX IF NOT EXISTS idx_mastery_challenges_project ON mastery_challenges(project_id)`,

      // mastery_xp: one row per completed challenge
      `CREATE TABLE IF NOT EXISTS mastery_xp (
        id TEXT PRIMARY KEY,
        challenge_id TEXT NOT NULL REFERENCES mastery_challenges(id),
        project_id TEXT NOT NULL,
        xp_earned INTEGER NOT NULL,
        completed_at INTEGER NOT NULL
      )`
    ]
  },
  {
    version: 3,
    statements: [
      // boss_xp: one row per defeated boss (#24), parallel to mastery_xp — no
      // FK to mastery_challenges since a boss isn't one; boss_id/project_id
      // are plain strings, same denormalized-reference convention mastery_xp
      // already uses for project_id.
      `CREATE TABLE IF NOT EXISTS boss_xp (
        id TEXT PRIMARY KEY,
        boss_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        xp_earned INTEGER NOT NULL,
        completed_at INTEGER NOT NULL
      )`
    ]
  },
  {
    version: 4,
    statements: [
      // library_items (M2-02): the shared global library — skills, rules,
      // prompts, personas, and tools — stored once at the app level, same
      // tier as boss_xp. Projects hold editable local copies that reference
      // a row here by id + version (see PROJECT_MIGRATIONS v9's
      // library_item_copies). `version` is a plain integer bumped in place
      // on each edit (no separate version-history table): this app does not
      // need to retrieve an old version's content, only to detect that a
      // local copy has drifted from the current one (copy.origin_version <
      // items.version). `content` holds the item's text for
      // skill/rule/prompt/persona; for a `tool` it holds a version pin /
      // reference string (e.g. an MCP server + version) rather than file
      // content, since a tool's real payload isn't app-owned text — see
      // library-service.ts.
      `CREATE TABLE IF NOT EXISTS library_items (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('skill', 'rule', 'prompt', 'persona', 'tool')),
        name TEXT NOT NULL,
        content TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_library_items_kind ON library_items(kind)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_library_items_kind_name ON library_items(kind, name)`
    ]
  }
]

// ---------------------------------------------------------------------------
// Migration runner
// ---------------------------------------------------------------------------

function runMigrations(
  db: Database.Database,
  migrations: Array<{ version: number; statements: string[] }>
): void {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at INTEGER NOT NULL
  )`)

  const getMaxVersion = db.prepare('SELECT MAX(version) as version FROM schema_migrations')
  const row = getMaxVersion.get() as { version: number | null }
  const currentVersion = row.version ?? 0

  for (const migration of migrations) {
    if (migration.version > currentVersion) {
      const applyMigration = db.transaction(() => {
        for (const stmt of migration.statements) {
          db.exec(stmt)
        }
        db
          .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
          .run(migration.version, Date.now())
      })
      applyMigration()
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Open (or create) a SQLite database, run pending migrations, and return it.
 *
 * @param dbPath   Path to the .db file, or `:memory:` for an in-process database
 *                 (useful in tests). For per-project databases the caller is
 *                 responsible for passing `<projectDir>/.shopfloor/state.db`.
 * @param flavor   Controls which migration set runs. `'global'` for the app-level
 *                 database at `userData/shopfloor.db`; `'project'` (default) for
 *                 per-project databases at `<projectPath>/.shopfloor/state.db`.
 */
export function getDatabase(
  dbPath: string,
  flavor: 'global' | 'project' = 'project'
): Database.Database {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true })
  }

  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  runMigrations(db, flavor === 'global' ? GLOBAL_MIGRATIONS : PROJECT_MIGRATIONS)
  return db
}
