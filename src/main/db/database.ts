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
      // `recordTriggerAction`.) See rework-signals.ts for where each one is
      // written and how `getHadRework` rolls them up.

      // Signal A (human-gate half): `run_pauses` (v11) already records that a
      // human-gate pause happened, but not what the developer decided.
      // Nullable because not every gate kind has an approve/reject decision
      // (e.g. 'file-overlap' doesn't), and because a pause closed by restart
      // recovery had no decision. Written by run-concurrency-service.ts's
      // `recordPauseResolved`.
      `ALTER TABLE run_pauses ADD COLUMN decision TEXT`,

      // Signal A (PR-review half): a PR review requesting changes is a
      // GitHub-side event with no existing local row at all for "this PR was
      // reviewed and changes were requested against this run" — a new table
      // keyed by run_id, since a run's PR can be reviewed more than once
      // (append-only log, same idiom as `run_file_touches`), not a single
      // current-state column.
      // Written by the `github:submit-review` handler once GitHub accepts a
      // review submitted from Shopfloor.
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
      // Written by `runner.ts`'s `if-grade-below` step.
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
      // Written by runner.ts's `submitRun`; metrics-service.ts's
      // pipeline-scoped queries filter on it.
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
  },
  {
    version: 17,
    statements: [
      // runs.launch_params: JSON of the per-run options a queued run needs to
      // start in a later app session (`StoredLaunchParams` in
      // run-concurrency-service.ts: entry point and model override; the
      // pipeline is already in `pipeline_name`). Written once at submit.
      // One JSON column rather than one per option, so that null means
      // exactly "submitted before this was stored, options unknown" instead
      // of being confused with "no override chosen".
      `ALTER TABLE runs ADD COLUMN launch_params TEXT`
    ]
  },
  {
    version: 18,
    statements: [
      // runs.stopped: 1 when a person stopped the run. Its status is 'failed',
      // as for every run that didn't finish, so that nothing counts it as done.
      `ALTER TABLE runs ADD COLUMN stopped INTEGER NOT NULL DEFAULT 0`
    ]
  },
  {
    version: 19,
    statements: [
      // runs.no_changes: 1 when a run went through every step but left the
      // project as it was. It isn't a failure, since some pipelines only report
      // something, but it must not look like finished work either.
      `ALTER TABLE runs ADD COLUMN no_changes INTEGER NOT NULL DEFAULT 0`
    ]
  },
  {
    version: 20,
    statements: [
      // wave_steps.done_by: 'person' when a person took the step over and did
      // it themselves. NULL for every step the run did.
      `ALTER TABLE wave_steps ADD COLUMN done_by TEXT`
    ]
  },
  {
    version: 21,
    statements: [
      // What this computer knows about each start in shopfloor.yaml that needs
      // no person. Only the ones a person turned on have a row, so a project
      // from someone else never starts anything by itself.
      `CREATE TABLE automatic_starts (
        pipeline_name TEXT NOT NULL,
        entry_point_id TEXT NOT NULL,
        settings TEXT,
        handled_until INTEGER,
        missed_at INTEGER,
        missed_count INTEGER NOT NULL DEFAULT 0,
        problem TEXT,
        PRIMARY KEY (pipeline_name, entry_point_id)
      )`,
      // runs.started_by: what started the run, in words. NULL when a person did.
      `ALTER TABLE runs ADD COLUMN started_by TEXT`
    ]
  },
  {
    version: 22,
    statements: [
      // tasks.placed_stage: the board column a person put the task in, and when.
      // It holds until a run of the task changes something after that; see
      // src/main/tasks/task-status.ts.
      `ALTER TABLE tasks ADD COLUMN placed_stage TEXT
        CHECK (placed_stage IN ('backlog', 'needs-you', 'in-review', 'done'))`,
      `ALTER TABLE tasks ADD COLUMN placed_at INTEGER`,

      // Board cards used to be quests, which were separate from tasks. Each one
      // becomes a task. A card never needed its project to be known here, while
      // a task does: ensureProjectRow fills these rows in.
      `INSERT OR IGNORE INTO projects (id, name, path, created_at, updated_at)
        SELECT DISTINCT project_id, project_id, project_id, 0, 0 FROM quests
        WHERE project_id NOT IN (SELECT id FROM projects)`,
      // An 'active' card was one a person had in hand, and no run of its own was
      // going, so it comes under "Needs you". What had a field of its own goes
      // into the description, which the agent reads.
      `INSERT INTO tasks (id, project_id, title, description, created_at, updated_at, placed_stage, placed_at)
        SELECT q.id, q.project_id, q.title,
          TRIM(COALESCE(q.description, '')
            || COALESCE(char(10, 10) || 'Finished when: ' || NULLIF(TRIM(q.criteria), ''), '')
            || COALESCE(char(10, 10) || 'Source: ' || NULLIF(TRIM(q.source), ''), '')
            || COALESCE(char(10, 10) || 'Linked tasks: ' || (
              SELECT GROUP_CONCAT(title, '; ') FROM (
                SELECT DISTINCT t.id, t.title FROM quest_runs qr
                JOIN runs r ON r.id = qr.run_id JOIN tasks t ON t.id = r.task_id
                WHERE qr.quest_id = q.id)), ''), char(10) || ' '),
          q.created_at, COALESCE(q.completed_at, q.created_at),
          CASE q.status WHEN 'active' THEN 'needs-you' WHEN 'cleared' THEN 'done' ELSE 'backlog' END,
          COALESCE(q.completed_at, q.created_at)
        FROM quests q`
      // `quests` and `quest_runs` stay as they were. Nothing reads them any more;
      // they are the way back if a card did not come over as it should.
    ]
  },
  {
    version: 23,
    statements: [
      // The Tech debt page: the problems of the last check, and what each check
      // counted. `failures` lists the tools that could not run, as JSON. The
      // `bosses` table from before stays as it was, and nothing reads it.
      `CREATE TABLE IF NOT EXISTS debt_problems (
        tool TEXT NOT NULL,
        file TEXT NOT NULL,
        rule TEXT NOT NULL,
        severity TEXT NOT NULL,
        line INTEGER NOT NULL,
        count INTEGER NOT NULL,
        message TEXT NOT NULL,
        since INTEGER NOT NULL,
        PRIMARY KEY (tool, file, rule)
      )`,
      `CREATE TABLE IF NOT EXISTS debt_checks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        checked_at INTEGER NOT NULL,
        errors INTEGER NOT NULL,
        warnings INTEGER NOT NULL,
        failures TEXT NOT NULL
      )`
    ]
  },
  {
    version: 24,
    statements: [
      // The run whose low grade led to a skill change, and whether its task is
      // tried again once the change is accepted.
      `ALTER TABLE rewrite_skill_proposals ADD COLUMN run_id TEXT`,
      `ALTER TABLE rewrite_skill_proposals ADD COLUMN retry INTEGER NOT NULL DEFAULT 0`
    ]
  },
  {
    version: 25,
    statements: [
      // What a tool's action measured (ToolResult in src/shared/tools.ts), as JSON.
      `ALTER TABLE wave_steps ADD COLUMN result_json TEXT`
    ]
  },
  {
    version: 26,
    statements: [
      // The items attached to a task, such as a circuit. See src/main/tasks/task-items.ts.
      `CREATE TABLE IF NOT EXISTS task_items (
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        id TEXT NOT NULL,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        version INTEGER,
        value_json TEXT NOT NULL,
        from_json TEXT NOT NULL,
        PRIMARY KEY (task_id, id)
      )`
    ]
  },
  {
    version: 27,
    statements: [
      // The type and name of what a step returned, as JSON. Not the items themselves.
      `ALTER TABLE wave_steps ADD COLUMN items_json TEXT`
    ]
  },
  {
    version: 28,
    statements: [
      // Every use of a tool by the step's agent (AgentToolUse in src/shared/ipc-types.ts), as a JSON list.
      `ALTER TABLE wave_steps ADD COLUMN tool_uses_json TEXT`
    ]
  },
  {
    version: 29,
    statements: [
      // The stages and fields of the Board, which a person can change. The first five have the ids that
      // tasks.placed_stage already holds, so every task stays where it was.
      `CREATE TABLE board_stages (id TEXT PRIMARY KEY, name TEXT NOT NULL, position REAL NOT NULL)`,
      `INSERT INTO board_stages VALUES ('backlog', 'Backlog', 1), ('running', 'Running', 2), ('needs-you', 'Needs you', 3), ('in-review', 'In review', 4), ('done', 'Done', 5)`,
      `CREATE TABLE board_moves (event TEXT PRIMARY KEY, stage_id TEXT NOT NULL REFERENCES board_stages(id))`,
      `INSERT INTO board_moves VALUES ('new', 'backlog'), ('started', 'running'), ('asks', 'needs-you'), ('review', 'in-review'), ('merged', 'done'),
        ('passed', 'done'), ('unchanged', 'needs-you'), ('failed', 'needs-you'), ('stopped', 'backlog')`,
      `CREATE TABLE board_fields (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, options_json TEXT NOT NULL, position REAL NOT NULL)`,
      `INSERT INTO board_fields VALUES ('type', 'Type', 'choice', '["Feature","Bug","Chore"]', 1)`,
      `CREATE TABLE task_fields (
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        field_id TEXT NOT NULL REFERENCES board_fields(id) ON DELETE CASCADE,
        value_json TEXT NOT NULL,
        PRIMARY KEY (task_id, field_id)
      )`,
      // The same column, without its fixed list of stages
      `ALTER TABLE tasks ADD COLUMN any_stage TEXT`,
      `UPDATE tasks SET any_stage = placed_stage`,
      `ALTER TABLE tasks DROP COLUMN placed_stage`,
      `ALTER TABLE tasks RENAME COLUMN any_stage TO placed_stage`
    ]
  },
  {
    version: 30,
    statements: [
      // What to work on first: the lowest comes first. Until now that was the newest.
      `ALTER TABLE tasks ADD COLUMN position REAL`,
      `UPDATE tasks SET position = (SELECT COUNT(*) FROM tasks o WHERE o.created_at > tasks.created_at OR (o.created_at = tasks.created_at AND o.rowid > tasks.rowid))`,
      `ALTER TABLE board_stages ADD COLUMN task_limit INTEGER`,
      // The dates are text such as 2026-12-31. result_json holds what was done, once it is finished.
      `CREATE TABLE sprints (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        goal TEXT NOT NULL DEFAULT '',
        starts_on TEXT,
        ends_on TEXT,
        state TEXT NOT NULL DEFAULT 'planned' CHECK (state IN ('planned', 'active', 'finished')),
        result_json TEXT,
        created_at INTEGER NOT NULL
      )`,
      `ALTER TABLE tasks ADD COLUMN sprint_id TEXT REFERENCES sprints(id) ON DELETE SET NULL`
    ]
  },
  {
    version: 31,
    statements: [
      // from blocks to, from relates to to, or to is a bug found in from.
      `CREATE TABLE task_links (
        from_task TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        to_task TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('blocks', 'relates', 'bug')),
        PRIMARY KEY (from_task, to_task, kind)
      )`,
      `CREATE INDEX idx_task_links_to ON task_links(to_task)`
    ]
  },
  {
    version: 32,
    statements: [
      // A list of { text, done }: what must be true before the task is done.
      `ALTER TABLE tasks ADD COLUMN done_when TEXT`,
      // The pipeline that starts when a person puts a task in this stage.
      `ALTER TABLE board_stages ADD COLUMN start_pipeline TEXT`,
      // The stage's name and the run's event when moves were last written down.
      `ALTER TABLE tasks ADD COLUMN seen_stage TEXT`,
      `ALTER TABLE tasks ADD COLUMN seen_event TEXT`,
      `CREATE TABLE task_moves (
        id INTEGER PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        at INTEGER NOT NULL,
        from_name TEXT NOT NULL,
        to_name TEXT NOT NULL,
        cause TEXT NOT NULL
      )`,
      `CREATE INDEX idx_task_moves_task ON task_moves(task_id)`
    ]
  },
  {
    version: 33,
    statements: [
      // Which task each one of an imported file became, so that a second import adds only what is new.
      `CREATE TABLE task_imports (
        source TEXT NOT NULL,
        key TEXT NOT NULL,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        PRIMARY KEY (source, key)
      )`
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
  },
  {
    version: 5,
    statements: [
      // M6-01 (schema only — no IPC/service logic in this phase, per the
      // "schema now, logic later" house convention, see v13-v16 above). The
      // courses/lessons/unlock-edges tier for Milestone 6's course-authoring
      // and -playback system. GLOBAL-flavor (not per-project): a course is
      // imported once into the app, same tier as `library_items`, not scoped
      // to a single project.

      // courses: one row per imported/authored course.
      // `version_stamp` is the system-generated, opaque version identity
      // (grill decision #26) — a hash or timestamp computed at export time,
      // NEVER an author-set version number. It is NOT the schema migration
      // version (`schema_migrations.version` above) — this is per-course
      // content versioning, unrelated to this database's own DDL versioning;
      // the similar name is coincidental to both being "the current version
      // of something," so a reader must not conflate the two.
      // `sandbox_mode` (grill decision #6): a course declares whether its
      // code tasks run in a disposable, course-owned sandbox project/worktree
      // (the default) or against the learner's real project — a per-course
      // author choice, not a global app setting. CHECK constrains it to the
      // two decided options.
      // `default_tutor_rules_ref` (grill decision #11/#18): a reference to
      // the course's default tutor rules file (reused Milestone 1 `Rule`
      // engine records) — a lesson may override this (decision #18), stored
      // on the lesson row below. Nullable: this phase only reserves the
      // column; M6-07 (a later phase) is what actually writes/reads a real
      // rules-file reference here. Stored as an opaque TEXT reference (not a
      // foreign key) because the rules-file storage format itself is M6-07's
      // job, not this phase's — this column only reserves the slot.
      // TODO(backend-engineer, M6-07 phase): define what `default_tutor_rules_ref`
      // actually points to (a library_items row id? a bundled file path
      // inside the course container?) and read/write it for real.
      // TODO(backend-engineer, M6-11 phase): read `sandbox_mode` when
      // starting a course to decide whether to create a disposable
      // sandbox worktree or operate against the learner's real project.
      `CREATE TABLE IF NOT EXISTS courses (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        version_stamp TEXT NOT NULL,
        sandbox_mode TEXT NOT NULL DEFAULT 'sandbox' CHECK (sandbox_mode IN ('sandbox', 'real-project')),
        default_tutor_rules_ref TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,

      // lessons: one row per lesson, FK to courses.
      // `id` is a stable, author-assigned or content-derived identifier, NOT
      // an auto-increment surrogate — load-bearing per the handoff: M6-04's
      // version-reconciliation mechanism (grill decision #27 — "keep by
      // stable lesson ID, drop the rest") and the unlock graph both depend
      // on a lesson ID remaining stable and meaningful across course
      // re-exports. TEXT PRIMARY KEY with no AUTOINCREMENT accomplishes
      // this: the author/authoring-tool controls the id's value and it
      // never shifts across re-imports of the same course, matching every
      // other ID in this schema's house convention anyway.
      // `track_name`/`track_color` (grill decision #20): denormalized pair
      // on the lesson row rather than a separate `tracks` table — tracks are
      // scoped to one course (not global/reusable across courses), and the
      // only query need identified so far is "what track is THIS lesson on,"
      // which a plain column answers directly. A separate table would only
      // pay off if tracks needed their own identity (e.g. renaming a track
      // and having every lesson on it update atomically) — not required by
      // any ticket or grill decision; nullable since a lesson may be on no
      // named track (the "shared" convergence lessons in
      // LessonUnlockGraph.stories.tsx carry no track color).
      // `completion_kind` mirrors LessonUnlockGraph.stories.tsx's
      // `CompletionKind` type exactly ('code-task' | 'quiz' | 'view').
      // `join_type` (grill decision #15's AND/OR requirement): a property of
      // this lesson as the TARGET/convergence point of its incoming unlock
      // edges, per the handoff's explicit guidance — "store this as a column
      // on `lessons` ... rather than per-edge, since the join type is a
      // property of the convergence point (the target), not of each
      // individual edge." Meaningless for a lesson with 0-1 incoming edges;
      // defaults to 'and' (matches the mock's `JOIN_TYPE[n.id] ?? 'and'`
      // fallback for un-badged nodes).
      // `tutor_rules_ref` (grill decision #18's per-lesson override): NULL
      // means "inherit the course's `default_tutor_rules_ref`"; a non-null
      // value is a full replace, not a layered restriction (grill decision
      // #23) — reading code must not attempt to merge this with the course
      // default.
      // `sort_order` is NOT included deliberately: a lesson's position is
      // governed by the unlock graph's topology (edges) and the authoring
      // canvas's x/y layout (stored on the edges/graph-layout concern, not
      // here), not a flat linear order — this is a non-linear course per
      // grill decision #15.
      `CREATE TABLE IF NOT EXISTS lessons (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        body TEXT,
        optional INTEGER NOT NULL DEFAULT 0,
        track_name TEXT,
        track_color TEXT,
        completion_kind TEXT NOT NULL DEFAULT 'view' CHECK (completion_kind IN ('code-task', 'quiz', 'view')),
        join_type TEXT NOT NULL DEFAULT 'and' CHECK (join_type IN ('and', 'or')),
        tutor_rules_ref TEXT,
        layout_x REAL,
        layout_y REAL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_lessons_course_id ON lessons(course_id)`,

      // lesson_unlock_edges: the prerequisite graph (grill decision #15).
      // Deliberately NOT modeled like `src/shared/pipeline-types.ts`'s `Edge`
      // (which carries `sourcePortId`/`targetPortId` for typed data flow) —
      // per the handoff, "no data-flow concept... a lesson-unlock edge
      // carries nothing but the prerequisite relationship, so no port
      // concept at all." Just the two lesson references. The join-type
      // (AND/OR) is NOT a column here — see `lessons.join_type` above; this
      // table only records which edges exist, never how they combine.
      // UNIQUE on (from_lesson_id, to_lesson_id): the same prerequisite
      // relationship shouldn't be recorded twice between the same pair
      // (an author could otherwise add it twice by accident in the canvas).
      `CREATE TABLE IF NOT EXISTS lesson_unlock_edges (
        id TEXT PRIMARY KEY,
        from_lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        to_lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        UNIQUE (from_lesson_id, to_lesson_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_lesson_unlock_edges_from ON lesson_unlock_edges(from_lesson_id)`,
      `CREATE INDEX IF NOT EXISTS idx_lesson_unlock_edges_to ON lesson_unlock_edges(to_lesson_id)`
    ]
  },
  {
    version: 6,
    statements: [
      // M6-02 (schema only, depends on M6-01's `lessons` table above). The
      // code-task stage/hint tier — grill decisions #30/#31/#33/#34/#35.

      // code_task_stages: a real ordered list of N gated stages per lesson
      // (grill decision #31 — "ordered, gated stages," explicitly NOT "a
      // single-row-per-task shortcut that would need reworking for stage
      // 2," per the handoff). FK to the owning lesson (a code task belongs
      // to exactly one lesson whose `completion_kind = 'code-task'' — not
      // enforced by a CHECK across tables, since SQLite can't express a
      // cross-table CHECK; left to the later service-logic phase to
      // validate on write).
      // `stage_order` is the explicit ordering column the handoff calls
      // for — "an explicit `stage_order` INTEGER column." No UNIQUE
      // constraint on (lesson_id, stage_order): reordering during authoring
      // (e.g. an in-place swap) would otherwise require a temporary
      // placeholder value to avoid a transient collision; left unconstrained
      // like `wave_steps` and other ordered-row tables in this file, with
      // ordering correctness left to the authoring UI/service layer.
      // `starting_files_ref` is a reference/blob column, not inline file
      // content — per the handoff, "the bundle format itself is M6-04's job;
      // for now, store a reference/blob column that M6-04's import/export
      // logic will populate." TEXT so it can hold either an opaque reference
      // string (a path inside the course bundle) or a JSON/blob payload —
      // M6-04 decides the concrete shape.
      // `test_path`/`run_command` (grill decision #35): a structured pair,
      // "not a single free-text command" — gives the system something to
      // validate/display meaningfully per-stage.
      // `dry_run_status` (grill decisions #30/#34): tracked PER STAGE, not
      // per code task — this is the column the handoff's M6-02 acceptance
      // criterion ("Dry-run status is tracked per stage, not per task") is
      // about. CHECK constrains to the state machine a dry run goes
      // through; 'not_run' is the default for a newly-authored stage.
      // Publishing (grill decision #34) requires every stage's
      // `dry_run_status = 'passed'`, not just the stage being edited — that
      // validation is later service-logic, not enforced here at the schema
      // level (SQLite can't express "all sibling rows satisfy X" as a
      // table-level CHECK).
      // TODO(backend-engineer, later phase): the publish-gate check reading
      // `dry_run_status` across every stage of every code task in a course
      // before allowing publish/export is M6-04's or a later phase's job.
      `CREATE TABLE IF NOT EXISTS code_task_stages (
        id TEXT PRIMARY KEY,
        lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        stage_order INTEGER NOT NULL,
        starting_files_ref TEXT,
        test_path TEXT NOT NULL DEFAULT '',
        run_command TEXT NOT NULL DEFAULT '',
        dry_run_status TEXT NOT NULL DEFAULT 'not_run' CHECK (dry_run_status IN ('not_run', 'running', 'passed', 'failed')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_code_task_stages_lesson_order ON code_task_stages(lesson_id, stage_order)`,

      // code_task_stage_hints: a flat, ordered, author-reorderable list of
      // markdown hints per stage (grill decision #30's "flat, ordered"
      // requirement), revealed progressively to the learner. `hint_order`
      // is the explicit ordering column, same convention as `stage_order`
      // above.
      `CREATE TABLE IF NOT EXISTS code_task_stage_hints (
        id TEXT PRIMARY KEY,
        stage_id TEXT NOT NULL REFERENCES code_task_stages(id) ON DELETE CASCADE,
        hint_order INTEGER NOT NULL,
        body TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_code_task_stage_hints_stage_order ON code_task_stage_hints(stage_id, hint_order)`
    ]
  },
  {
    version: 7,
    statements: [
      // M6-03 (schema only, depends on M6-01's `lessons` and M6-02's
      // `code_task_stages` above). Progression tracking — grill decisions
      // #7/#25/#27.
      //
      // Deliberately entirely separate from the existing Mastery Challenge
      // XP tables (`mastery_challenges`/`mastery_xp`, v2 above) — NO foreign
      // key or join path couples the two tiers, per the handoff and grill
      // decision #7: Mastery XP means "challenges generated from your own
      // real production work"; course completion is a different concept
      // that must not blur that number. Nothing in this migration
      // references `mastery_challenges`/`mastery_xp`/`boss_xp`, by design.
      //
      // Normalized one-row-per-completed-lesson/stage, NOT one JSON blob per
      // course — per the handoff: "a learner's completion record for a
      // lesson ID that still exists in a newer course version must be
      // preservable by that ID alone," which a normalized table keyed by
      // lesson_id reconciles far more easily than unpacking/repacking a
      // single blob would (grill decision #27's keep-by-stable-ID
      // mechanism). No `learner_id`/`user_id` concept exists anywhere in
      // this codebase (no accounts/server per VISION.md's non-goal,
      // reaffirmed grill decision §5) — progress is simply per-course, one
      // learner using one local app installation; a future multi-profile
      // feature would need its own migration, not guessed at here.

      // course_enrollments: one row per (local) learner's relationship to
      // one imported course — tracks which track they're currently on
      // (grill decision #25: a learner can revisit a branch point and pick
      // a different track later) and which course version they last saw an
      // update notice for (grill decisions #28/#36/#38 — the version-update
      // modal shown on re-import needs to know what the learner last saw to
      // compute what's new/dropped). `current_track` is a plain TEXT (not
      // a FK) matching `lessons.track_name`'s free-text convention — a
      // track has no separate identity table (see v5's lessons note).
      `CREATE TABLE IF NOT EXISTS course_enrollments (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
        current_track TEXT,
        last_seen_version_stamp TEXT,
        started_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (course_id)
      )`,

      // lesson_progress: one row per (enrollment, lesson) completion record
      // — the normalized, per-lesson-ID-reconcilable shape the handoff
      // calls for. A row's mere existence with `completed_at NOT NULL`
      // means that lesson is complete; per grill decision #25, progress on
      // a track the learner has since left is preserved here (not deleted)
      // by lesson_id alone, so switching back resumes correctly. When a
      // course update drops a lesson ID (grill decision #27), the
      // corresponding row here is removed by the `ON DELETE CASCADE` from
      // `lessons` the moment the superseding M6-04 import logic deletes the
      // old lesson row — this schema makes that the natural outcome rather
      // than something a later phase has to remember to clean up by hand.
      `CREATE TABLE IF NOT EXISTS lesson_progress (
        id TEXT PRIMARY KEY,
        enrollment_id TEXT NOT NULL REFERENCES course_enrollments(id) ON DELETE CASCADE,
        lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        completed_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (enrollment_id, lesson_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_lesson_progress_enrollment ON lesson_progress(enrollment_id)`,
      `CREATE INDEX IF NOT EXISTS idx_lesson_progress_lesson ON lesson_progress(lesson_id)`,

      // code_task_stage_progress: finer-grained than lesson_progress — a
      // code task with 2+ gated stages (grill decision #31) needs each
      // stage's own completion tracked, since a lesson with a multi-stage
      // code task isn't "done" until its last stage passes, and the player
      // needs to know which earlier stages are already unlocked/passed to
      // gate stage N+1. Separate table (not a column on lesson_progress)
      // because a lesson has zero-to-many stages via `code_task_stages`,
      // not a fixed shape lesson_progress could hold as columns.
      `CREATE TABLE IF NOT EXISTS code_task_stage_progress (
        id TEXT PRIMARY KEY,
        enrollment_id TEXT NOT NULL REFERENCES course_enrollments(id) ON DELETE CASCADE,
        stage_id TEXT NOT NULL REFERENCES code_task_stages(id) ON DELETE CASCADE,
        completed_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (enrollment_id, stage_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_code_task_stage_progress_enrollment ON code_task_stage_progress(enrollment_id)`,
      `CREATE INDEX IF NOT EXISTS idx_code_task_stage_progress_stage ON code_task_stage_progress(stage_id)`
    ]
  },
  {
    version: 8,
    statements: [
      // M6-06 Phase 2 (schema addition found during the backend-engineer
      // handoff for M6-06 — the lesson-content-block editor's data model was
      // never given a table in Phase 1's M6-01/M6-02 migrations, which only
      // covered the unlock graph and code-task stages. Added here directly
      // (no separate database-developer phase for M6 Phase 2) since the
      // M6-06 handoff explicitly calls for "the data model for both
      // question types" to be built by this ticket.

      // lesson_content_blocks: the ordered list of a single lesson's own
      // content blocks (text / code-task / quiz), per
      // CourseBuilder.stories.tsx's vertical block list. A lesson's blocks
      // are linear (block 1 -> 2 -> 3), unlike the course-level unlock graph
      // (non-linear) — see that story file's header comment. `text_body`
      // is only populated for kind='text'. `code_task_lesson_id` is the
      // integration seam the M6-06 handoff calls for ("a `codeTaskLessonId`
      // FK or similar") for the code-task block type — M6-09 builds the real
      // code-task authoring surface this points into; for now it's just an
      // opaque reference (defaults to this block's own `lesson_id`, since a
      // code-task block today can only ever reference its own lesson's
      // `code_task_stages`, already scoped by lesson_id).
      `CREATE TABLE IF NOT EXISTS lesson_content_blocks (
        id TEXT PRIMARY KEY,
        lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        block_order INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('text', 'code-task', 'quiz')),
        text_body TEXT,
        code_task_lesson_id TEXT REFERENCES lessons(id),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_lesson_content_blocks_lesson_order ON lesson_content_blocks(lesson_id, block_order)`,

      // quiz_questions: one row per question inside a quiz block, typed
      // PER-QUESTION (not per-quiz) per the M6-06 handoff. `question_type`
      // decides which of the two type-specific column groups is populated:
      // multiple-choice/exact-answer uses `options_json` (a JSON array of
      // `{id, text}`) + `correct_option_id`, graded as a plain local
      // correctness check (no AI); open-ended uses `expected_answer` (a
      // rubric/expected-answer field) and is graded via M6-13's
      // `DimensionGrade` reuse — a later phase, left as an integration seam
      // (see `lesson-content-service.ts`'s `gradeOpenEndedAnswer`).
      `CREATE TABLE IF NOT EXISTS quiz_questions (
        id TEXT PRIMARY KEY,
        block_id TEXT NOT NULL REFERENCES lesson_content_blocks(id) ON DELETE CASCADE,
        question_order INTEGER NOT NULL,
        question_type TEXT NOT NULL CHECK (question_type IN ('multiple-choice', 'open-ended')),
        prompt TEXT NOT NULL DEFAULT '',
        options_json TEXT,
        correct_option_id TEXT,
        expected_answer TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_quiz_questions_block_order ON quiz_questions(block_id, question_order)`
    ]
  },
  {
    version: 9,
    statements: [
      // M6-07 (schema addition, same phase/reasoning as v8 above). Tutor-rule
      // storage — reuses ONLY the tier vocabulary from Milestone 1's `Rule`
      // type (locked/overridable/recommended), deliberately NOT the full
      // pipeline `Rule` shape (no `kind`/`condition`/edge fields — a tutor
      // rule has no edge-routing/condition concept) and deliberately NOT
      // `governanceScope` (dropped entirely per the developer's resolution of
      // TutorRulesEditor.stories.tsx's open question — a tutor rule only
      // ever governs the tutor, there's no second actor to scope it to).
      //
      // A rule *set* (not a single flat rules table) because a course's
      // default rules and a lesson's override are two independent,
      // full-replace-only lists (grill decision #23) that must never merge —
      // `courses.default_tutor_rules_ref` / `lessons.tutor_rules_ref`
      // (both already exist from Phase 1 as opaque TEXT references) each
      // point at one `tutor_rule_sets.id`. `tutor_rule_sets` itself carries
      // no content — it exists only so `tutor_rules` rows have a stable
      // parent to cascade-delete from and so a ref column has something
      // concrete to point at.
      `CREATE TABLE IF NOT EXISTS tutor_rule_sets (
        id TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,

      // tutor_rules: one row per rule in a set, ordered (`rule_order`, same
      // explicit-ordering convention as `code_task_stages.stage_order`).
      // `label` is the plain-English description of the governed action
      // (TutorRulesEditor.stories.tsx's `TutorRule.label`) — there is no
      // machine-checkable `condition` for a tutor rule; the one rule this
      // system DOES enforce mechanically (the graded-file-write guardrail)
      // is deliberately NOT a row in this table at all — see
      // `tutor-rules-service.ts`'s hardcoded, always-on check, kept
      // separate and non-authorable per the story file's "Built-in
      // guardrail" design.
      `CREATE TABLE IF NOT EXISTS tutor_rules (
        id TEXT PRIMARY KEY,
        rule_set_id TEXT NOT NULL REFERENCES tutor_rule_sets(id) ON DELETE CASCADE,
        rule_order INTEGER NOT NULL,
        tier TEXT NOT NULL CHECK (tier IN ('locked', 'overridable', 'recommended')),
        label TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_tutor_rules_set_order ON tutor_rules(rule_set_id, rule_order)`
    ]
  },
  {
    version: 10,
    statements: [
      // M6 Phase 3 (backend-engineer-m6-phase3). Three small additions needed
      // by M6-08/M6-10/M6-11, bundled into one migration per the house
      // convention of assigning the next sequential version once per phase.

      // 1. lesson_activity_entries (M6-08): the lesson-scoped activity feed
      // the tutor's refusal/redirect two-step moment writes to. NOT the
      // existing `agent_messages` table — that table is per-project-DB and
      // keyed to a pipeline `run_id` (a concept lessons don't have, since
      // courses/lessons are GLOBAL-tier data); a lesson has no run. This is
      // a new, parallel, lesson-scoped feed instead, same tier as
      // `lessons` itself. `kind = 'blocked'` rows are the refusal half of
      // the two-step moment; the very next row for the same lesson (ordered
      // by `created_at`) is the redirected permitted action — the ordering
      // AC is satisfied by insertion order, not by a separate "pairs with"
      // column, since nothing else ever reorders or deletes a row here.
      `CREATE TABLE IF NOT EXISTS lesson_activity_entries (
        id TEXT PRIMARY KEY,
        lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        actor TEXT NOT NULL CHECK (actor IN ('learner', 'tutor')),
        kind TEXT NOT NULL CHECK (kind IN ('ask', 'action', 'blocked')),
        content TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_lesson_activity_entries_lesson ON lesson_activity_entries(lesson_id, created_at)`,

      // 2. course_enrollments gets two new nullable columns (M6-10's
      // architecture resolution): the disposable, course-owned project
      // `createWorktree` runs against when `courses.sandbox_mode =
      // 'sandbox'`. Created once per course (on first code-task
      // execution) and reused for the rest of that course's enrollment —
      // these columns are where that reuse is remembered. `sandbox_project_id`
      // is a real row id in the GLOBAL `projects` table (the same one
      // `worktree:*` handlers already resolve a project's path through);
      // `sandbox_project_path` denormalizes the path alongside it purely to
      // avoid a second lookup on every code-task run. Both NULL until the
      // first sandbox-mode code task actually executes, and both irrelevant
      // (left NULL) for a course whose `sandbox_mode = 'real-project'`.
      `ALTER TABLE course_enrollments ADD COLUMN sandbox_project_id TEXT`,
      `ALTER TABLE course_enrollments ADD COLUMN sandbox_project_path TEXT`,

      // 3. courses.track_definitions (M6-11): the course-level list of named/
      // colored tracks an author manages in the settings panel, offered to
      // M6-05's unlock-graph canvas as options when assigning a lesson's
      // track. A plain JSON array (`[{name, color}]`), not a separate table —
      // same reasoning `lessons.track_name`/`track_color` already used
      // (v5's comment): tracks have no identity of their own to look up by,
      // only a name a lesson's free-text column already carries; this column
      // is just the author-managed palette, not a source of truth any FK
      // points at. Defaults to an empty array.
      `ALTER TABLE courses ADD COLUMN track_definitions TEXT NOT NULL DEFAULT '[]'`
    ]
  },
  {
    version: 11,
    statements: [
      // M6 Phase 5 (final phase, backend-engineer-m6-phase5). Two small
      // additions needed by M6-14's course list/player and its
      // real-project↔course link gap.

      // 1. courses.source (M6-14): distinguishes Shopfloor's own first-party
      // "set courses" from a teacher/colleague's imported "learning packet"
      // (grill decision #4 — both first-class, same tooling, but the list
      // page visually distinguishes them per CourseList.stories.tsx's source
      // chip + accent bar). Defaults to 'imported' because the ONLY existing
      // writer of a `courses` row today is `importCourseBundle`
      // (course-bundle-service.ts) — every course that exists before this
      // migration, and every course a learner imports from a file, is by
      // definition an imported packet. M6-15's starter-course seed module is
      // the one caller that explicitly flips this to 'set' after seeding,
      // via `setCourseSource`.
      `ALTER TABLE courses ADD COLUMN source TEXT NOT NULL DEFAULT 'imported' CHECK (source IN ('set', 'imported'))`,

      // 2. course_enrollments.real_project_id (M6-14): closes the gap M6-10's
      // phase explicitly flagged — "no schema/UI anywhere links a course to
      // one of the learner's real projects." A nullable reference to the
      // GLOBAL `projects` table (the same table `ensureSandboxProject`
      // already registers a disposable sandbox project into), resolved once
      // via a "choose your project" picker shown the first time a
      // `sandbox_mode = 'real-project'` course is started, then reused for
      // the rest of that course's enrollment — same one-time-resolve-then-
      // remember shape `sandbox_project_id`/`_path` (v10) already
      // established for the sandbox case. Irrelevant (left NULL) for a
      // `sandbox_mode = 'sandbox'` course.
      `ALTER TABLE course_enrollments ADD COLUMN real_project_id TEXT REFERENCES projects(id)`
    ]
  },
  {
    version: 12,
    statements: [
      // Courses the person made or copied here. A column of its own, because
      // SQLite can't widen the CHECK on `source` without rebuilding the table.
      `ALTER TABLE courses ADD COLUMN made_here INTEGER NOT NULL DEFAULT 0`
    ]
  },
  {
    version: 13,
    statements: [
      // Whether the person agreed to run a code task's command. See course-commands.ts.
      `ALTER TABLE code_task_stages ADD COLUMN command_allowed INTEGER NOT NULL DEFAULT 0`,
      `UPDATE code_task_stages SET command_allowed = 1 WHERE lesson_id IN (
         SELECT lessons.id FROM lessons JOIN courses ON courses.id = lessons.course_id
         WHERE courses.source = 'set' OR courses.made_here = 1)`
    ]
  },
  {
    version: 14,
    statements: [
      // The guided lessons of the tools, which ship with the app
      `CREATE TABLE tool_lesson_progress (
        lesson_id TEXT PRIMARY KEY,
        steps_done INTEGER NOT NULL,
        finished_at INTEGER
      )`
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
  try {
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    runMigrations(db, flavor === 'global' ? GLOBAL_MIGRATIONS : PROJECT_MIGRATIONS)
  } catch (err) {
    // Otherwise the unusable file stays open, and on Windows nobody can
    // repair, replace or delete it until the app quits.
    db.close()
    throw err
  }
  return db
}
