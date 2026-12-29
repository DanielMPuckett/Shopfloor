import type Database from 'better-sqlite3'
import type { StopGateKind, RunPause } from '../../shared/ipc-types'
import type { PortItem } from '../../shared/pipeline-types'

// ---------------------------------------------------------------------------
// M3-01 — storage only, for Milestone 3's run-concurrency features (per-project
// run limit, run queueing, file-overlap detection). This module does not
// enforce the limit, decide when to queue a run, or decide what counts as an
// overlap — that's M3-02's job. It only persists and retrieves the data M3-02
// needs to make those decisions.
// ---------------------------------------------------------------------------

// ---- Run-limit setting -----------------------------------------------------
//
// Reuses the existing per-project `settings` key/value table (same table
// settings:set-theme / tech_debt_tooling already use) rather than a new
// column or table — Milestone 1's grill decided the limit is a per-project,
// user-set number; since this is the per-project DB (one file per project),
// "per-project" is already implicit in which DB the row lives in, exactly
// like quests/wave_steps have no project_id column.

const RUN_LIMIT_SETTINGS_KEY = 'run_limit'

/** Default concurrent-run limit when a project has never set one. */
export const DEFAULT_RUN_LIMIT = 1

/**
 * Persists the project's run-limit setting. Callers are responsible for
 * validating `limit` is a positive integer before calling this — this
 * function does not enforce that.
 */
export function setRunLimit(db: Database.Database, limit: number): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(RUN_LIMIT_SETTINGS_KEY, String(limit))
}

/** The project's run-limit setting, or `DEFAULT_RUN_LIMIT` if never set. */
export function getRunLimit(db: Database.Database): number {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(RUN_LIMIT_SETTINGS_KEY) as
    | { value: string }
    | undefined
  if (row == null) return DEFAULT_RUN_LIMIT
  const parsed = Number(row.value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_RUN_LIMIT
}

// ---- File-touch tracking ----------------------------------------------------
//
// run_file_touches is an append-only log (migration v10): a run may touch the
// same file more than once, so this never deduplicates or updates in place.

export interface RunFileTouch {
  id: string
  runId: string
  filePath: string
  touchedAt: number
}

interface RunFileTouchRow {
  id: string
  run_id: string
  file_path: string
  touched_at: number
}

function rowToRunFileTouch(row: RunFileTouchRow): RunFileTouch {
  return {
    id: row.id,
    runId: row.run_id,
    filePath: row.file_path,
    touchedAt: row.touched_at
  }
}

/** Records that `runId` touched `filePath`. Call once per touch — see module note on dedup. */
export function recordFileTouch(db: Database.Database, runId: string, filePath: string): RunFileTouch {
  const row: RunFileTouchRow = {
    id: crypto.randomUUID(),
    run_id: runId,
    file_path: filePath,
    touched_at: Date.now()
  }

  db.prepare(
    `INSERT INTO run_file_touches (id, run_id, file_path, touched_at)
     VALUES (@id, @run_id, @file_path, @touched_at)`
  ).run(row)

  return rowToRunFileTouch(row)
}

/** All touches for a given file path across every run, oldest first — M3-02's overlap check. */
export function getFileTouchesByPath(db: Database.Database, filePath: string): RunFileTouch[] {
  const rows = db
    .prepare(`SELECT * FROM run_file_touches WHERE file_path = ? ORDER BY touched_at ASC`)
    .all(filePath) as RunFileTouchRow[]
  return rows.map(rowToRunFileTouch)
}

/** All touches recorded for a given run, oldest first. */
export function getFileTouchesForRun(db: Database.Database, runId: string): RunFileTouch[] {
  const rows = db
    .prepare(`SELECT * FROM run_file_touches WHERE run_id = ? ORDER BY touched_at ASC`)
    .all(runId) as RunFileTouchRow[]
  return rows.map(rowToRunFileTouch)
}

// ---- M3-02: run-limit enforcement + queueing -------------------------------
//
// `runs` has no `project_id` column (a run belongs to a task, a task to a
// project) — every query below joins through `tasks` to scope by project,
// same as `wave-service.ts`'s existing project-scoped queries.

/** Non-terminal statuses that count against a project's run-limit. Deliberately
 *  excludes 'queued' (not yet running, doesn't occupy a slot) and the terminal
 *  'success'/'failed' (finished, freed its slot already). */
const ACTIVE_RUN_STATUSES = ['pending', 'running'] as const

/** How many of the project's runs currently occupy a concurrency slot. */
export function countActiveRunsForProject(db: Database.Database, projectId: string): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) as count
       FROM runs r
       JOIN tasks t ON t.id = r.task_id
       WHERE t.project_id = ? AND r.status IN (${ACTIVE_RUN_STATUSES.map(() => '?').join(',')})`
    )
    .get(projectId, ...ACTIVE_RUN_STATUSES) as { count: number }
  return row.count
}

/** Whether `runId` has not yet reached a terminal state ('success'/'failed'). Returns
 *  false for an unknown run id — never treated as "still active" by a caller that got
 *  the id from a stale/deleted record. */
export function isRunNonTerminal(db: Database.Database, runId: string): boolean {
  const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string } | undefined
  return row != null && row.status !== 'success' && row.status !== 'failed'
}

/** The oldest still-`'queued'` run for a project, by insertion order (`rowid` — `runs`
 *  has no `created_at` column), or `undefined` if none are queued. */
export function getOldestQueuedRunForProject(
  db: Database.Database,
  projectId: string
): { runId: string; taskId: string } | undefined {
  const row = db
    .prepare(
      `SELECT r.id as run_id, r.task_id as task_id
       FROM runs r
       JOIN tasks t ON t.id = r.task_id
       WHERE t.project_id = ? AND r.status = 'queued'
       ORDER BY r.rowid ASC
       LIMIT 1`
    )
    .get(projectId) as { run_id: string; task_id: string } | undefined
  return row != null ? { runId: row.run_id, taskId: row.task_id } : undefined
}

// ---- Recovery after a restart ----------------------------------------------
//
// Storage half of `run-recovery.ts`. Everything here is only valid at app
// startup, before this session has started any run: that is the one moment
// when a 'pending'/'running' row is certain to have no live process behind it.

/** What a queued run needs, beyond `pipeline_name`, to start in a later session. */
export interface StoredLaunchParams {
  entryPointId?: string
  modelOverride?: string
  /** What a handoff passed to this run. */
  inputItems?: PortItem[]
  /** The automatic starts that led to this run, first to last, so that none can start itself again. */
  startChain?: string[]
  /** Works on the project as it is now, with what is not committed yet. Nothing is pushed. */
  uncommitted?: boolean
  /** The run with a low grade that this one tries again. */
  retryOf?: string
}

export interface QueuedRun {
  runId: string
  taskId: string
  pipelineName: string | null
  /** Raw `runs.launch_params` JSON — null on rows older than migration v17. */
  launchParamsJson: string | null
  isEvaluation: boolean
}

/** Every queued run for a project, oldest first (same order as `getOldestQueuedRunForProject`). */
export function getQueuedRunsForProject(db: Database.Database, projectId: string): QueuedRun[] {
  const rows = db
    .prepare(
      `SELECT r.id, r.task_id, r.pipeline_name, r.launch_params, t.is_evaluation
       FROM runs r
       JOIN tasks t ON t.id = r.task_id
       WHERE t.project_id = ? AND r.status = 'queued'
       ORDER BY r.rowid ASC`
    )
    .all(projectId) as Array<{
    id: string
    task_id: string
    pipeline_name: string | null
    launch_params: string | null
    is_evaluation: number
  }>
  return rows.map((row) => ({
    runId: row.id,
    taskId: row.task_id,
    pipelineName: row.pipeline_name,
    launchParamsJson: row.launch_params,
    isEvaluation: row.is_evaluation === 1
  }))
}

/** Marks a queued run that can't be started as failed, so it stops waiting. */
export function failQueuedRun(db: Database.Database, runId: string, error: string): void {
  db.prepare(`UPDATE runs SET status = 'failed', error = ?, completed_at = ? WHERE id = ?`).run(
    error,
    Date.now(),
    runId
  )
}

/**
 * Closes out every run the previous session left 'pending' or 'running':
 * the run fails, its open pauses resolve with no decision (nobody made one),
 * and its unfinished steps and worktree session are marked failed. The
 * worktree folder and branch stay on disk, since they may hold work the
 * developer wants; ending the session row only gives its port block back.
 *
 * `completed_at`/`duration_ms` stay null on purpose: when the work stopped is
 * unknown, and using "now" would count the time the app was closed as run
 * time in the metrics.
 */
export function failInterruptedRuns(db: Database.Database, projectId: string): number {
  const failAll = db.transaction((): number => {
    const runs = db
      .prepare(
        `SELECT r.id, (SELECT ws.path FROM worktree_sessions ws
                       WHERE ws.run_id = r.id AND ws.status = 'active'
                       ORDER BY ws.started_at DESC LIMIT 1) AS worktree_path
         FROM runs r
         JOIN tasks t ON t.id = r.task_id
         WHERE t.project_id = ? AND r.status IN (${ACTIVE_RUN_STATUSES.map(() => '?').join(',')})`
      )
      .all(projectId, ...ACTIVE_RUN_STATUSES) as Array<{ id: string; worktree_path: string | null }>

    const now = Date.now()
    for (const run of runs) {
      const kept = run.worktree_path != null ? ` Any unfinished work was left in ${run.worktree_path}.` : ''
      db.prepare(`UPDATE runs SET status = 'failed', error = ? WHERE id = ?`).run(
        `Run interrupted: Shopfloor closed before it finished.${kept}`,
        run.id
      )
      db.prepare(`UPDATE run_pauses SET resolved_at = ? WHERE run_id = ? AND resolved_at IS NULL`).run(now, run.id)
      db.prepare(`UPDATE wave_steps SET status = 'failed' WHERE run_id = ? AND status IN ('running', 'blocked')`).run(
        run.id
      )
      db.prepare(
        `UPDATE worktree_sessions SET status = 'failed', completed_at = ? WHERE run_id = ? AND status = 'active'`
      ).run(now, run.id)
    }
    return runs.length
  })
  return failAll()
}

// ---- M3-02: single-writer-per-file-path mutex ------------------------------
//
// The file-overlap check-then-record (runner.ts's guardFileOverlap) is a
// classic check-then-act race: two runs could both read "no overlap" before
// either records its own touch. This process never has more than one
// in-flight SQLite call anyway (better-sqlite3 is synchronous), but the
// overlap check + record spans an `await pauseForStopGate` when a pause
// actually fires, and — more importantly — two *different* files' checks
// must never serialize behind each other just because they happen to run
// concurrently. A per-file-path promise chain gives exactly that: calls for
// the *same* path queue behind one another (so one callback's read-then-write
// is never interleaved with another's for that path); calls for *different*
// paths run fully independently. This is an in-process mitigation only — it
// does nothing for two separate Shopfloor processes touching the same
// project, which isn't a scenario this app supports today (single Electron
// main process per project DB).
const fileTouchQueues = new Map<string, Promise<unknown>>()

export function runExclusiveForFile<T>(filePath: string, fn: () => Promise<T>): Promise<T> {
  const prior = fileTouchQueues.get(filePath) ?? Promise.resolve()
  const result = prior.then(fn, fn)
  // Chain a void, always-resolving tail so one callback's rejection never
  // poisons the queue for the next caller on this path.
  fileTouchQueues.set(
    filePath,
    result.then(
      () => undefined,
      () => undefined
    )
  )
  return result
}

// ---- M3-07b: persisted pause state -----------------------------------------
//
// Storage, now wired in from `runner.ts`'s `pauseForStopGate`/`resolveGate`
// (every pause/resolution goes through those two, see runner.ts's own
// comments) and read by the Hub via `run:get-active-pauses`.
// `RunPause` itself lives in `shared/ipc-types.ts`, not here — the Hub
// (renderer) needs the same shape, and this module re-exports it below so
// existing callers importing it from here keep working.

export type { RunPause }

interface RunPauseRow {
  id: string
  run_id: string
  step_name: string
  gate_kind: string
  context_json: string
  created_at: number
  resolved_at: number | null
}

function rowToRunPause(row: RunPauseRow): RunPause {
  return {
    id: row.id,
    runId: row.run_id,
    stepName: row.step_name,
    gateKind: row.gate_kind as StopGateKind,
    contextJson: row.context_json,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at
  }
}

/**
 * Records that `runId` has just paused at `stepName` for `gateKind`. Call
 * once per pause (the same spot `pauseForStopGate` itself would call from,
 * once wired) — this does not check for or dedupe against an already-active
 * pause for the same run/step, since the one-pause-at-a-time-per-step
 * invariant is `pendingGates`' job (a `gateKey` can only hold one resolver),
 * not this table's.
 */
export function recordPauseStart(
  db: Database.Database,
  runId: string,
  stepName: string,
  gateKind: StopGateKind,
  context: Record<string, unknown> = {}
): RunPause {
  const row: RunPauseRow = {
    id: crypto.randomUUID(),
    run_id: runId,
    step_name: stepName,
    gate_kind: gateKind,
    context_json: JSON.stringify(context),
    created_at: Date.now(),
    resolved_at: null
  }

  db.prepare(
    `INSERT INTO run_pauses (id, run_id, step_name, gate_kind, context_json, created_at, resolved_at)
     VALUES (@id, @run_id, @step_name, @gate_kind, @context_json, @created_at, @resolved_at)`
  ).run(row)

  return rowToRunPause(row)
}

/**
 * Marks the currently-active pause (if any) for `runId`/`stepName` as
 * resolved, storing the developer's `decision` on it. No-op (returns false)
 * if none is active — a stale/duplicate call, or a pause never recorded in
 * the first place, is never an error here.
 *
 * 'file-overlap' always keeps a null decision: it asks "is it safe to write
 * this file now?", not "is this work acceptable?", so rejecting it must never
 * be read as rework by `getHadRework`.
 */
export function recordPauseResolved(
  db: Database.Database,
  runId: string,
  stepName: string,
  decision: string | null = null
): boolean {
  const result = db
    .prepare(
      `UPDATE run_pauses
       SET resolved_at = ?, decision = CASE WHEN gate_kind = 'file-overlap' THEN NULL ELSE ? END
       WHERE run_id = ? AND step_name = ? AND resolved_at IS NULL`
    )
    .run(Date.now(), decision, runId, stepName)
  return result.changes > 0
}

/** Every currently-active (`resolved_at IS NULL`) pause for a project's runs,
 *  oldest first — the Hub's "needs you" fan-out query. Joins through
 *  tasks for project scoping, same as `countActiveRunsForProject` (`runs`
 *  has no `project_id` column of its own). */
export function getActivePausesForProject(db: Database.Database, projectId: string): RunPause[] {
  const rows = db
    .prepare(
      `SELECT p.*
       FROM run_pauses p
       JOIN runs r ON r.id = p.run_id
       JOIN tasks t ON t.id = r.task_id
       WHERE t.project_id = ? AND p.resolved_at IS NULL
       ORDER BY p.created_at ASC`
    )
    .all(projectId) as RunPauseRow[]
  return rows.map(rowToRunPause)
}

/** All pauses (active or resolved) recorded for a given run, oldest first. */
export function getPausesForRun(db: Database.Database, runId: string): RunPause[] {
  const rows = db
    .prepare(`SELECT * FROM run_pauses WHERE run_id = ? ORDER BY created_at ASC`)
    .all(runId) as RunPauseRow[]
  return rows.map(rowToRunPause)
}
