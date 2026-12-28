import type Database from 'better-sqlite3'

// ---------------------------------------------------------------------------
// M5-01: hadRework rollup.
//
// `hadRework` is deliberately NOT a stored column anywhere — it's derived on
// read from the three independent signals below, so it can never drift from
// its sources (the alternative — a cached column someone forgets to update
// at one of the three write sites — is exactly the kind of bug this avoids).
//
// The three signals, and where each one is written:
//   1. `retry_task` trigger-action — grading-engine.ts's `recordTriggerAction`
//      (`grade_results.trigger_action = 'retry_task'`).
//   2. A rejection against the run — either `run_pauses.decision = 'reject'`,
//      written when any human decision gate resolves (run-concurrency-service's
//      `recordPauseResolved`), or a `pr_review_events` row with
//      `decision = 'changes_requested'`, written by `recordPrReviewEvent` from
//      the `github:submit-review` handler. Reviews made on github.com itself
//      are not seen.
//   3. An `if-grade-below` step routing the run to its `then_pipeline`
//      (remediation/failure) branch — `if_grade_branch_routes.branch = 'then'`,
//      written by `recordGradeBranchRoute` from runner.ts.
//
// Runs that finished before these writers existed have no such rows and keep
// reading as "no rework".
// ---------------------------------------------------------------------------

/**
 * Returns true if `runId` hit any of the three "rework" signals described
 * above, false if it hit none. Never reads a cached/derived column — always
 * recomputed from the underlying rows, so it can't drift from its sources.
 */
export function getHadRework(db: Database.Database, runId: string): boolean {
  const hadRetry = db
    .prepare(`SELECT 1 FROM grade_results WHERE run_id = ? AND trigger_action = 'retry_task' LIMIT 1`)
    .get(runId)
  if (hadRetry != null) return true

  const hadGateRejection = db
    .prepare(`SELECT 1 FROM run_pauses WHERE run_id = ? AND decision = 'reject' LIMIT 1`)
    .get(runId)
  if (hadGateRejection != null) return true

  const hadPrChangesRequested = db
    .prepare(`SELECT 1 FROM pr_review_events WHERE run_id = ? AND decision = 'changes_requested' LIMIT 1`)
    .get(runId)
  if (hadPrChangesRequested != null) return true

  const hadFailureBranch = db
    .prepare(`SELECT 1 FROM if_grade_branch_routes WHERE run_id = ? AND branch = 'then' LIMIT 1`)
    .get(runId)
  if (hadFailureBranch != null) return true

  return false
}

/** Logs which side an `if-grade-below` step took. Append-only: one row per evaluation. */
export function recordGradeBranchRoute(
  db: Database.Database,
  runId: string,
  stepName: string,
  dimension: string,
  branch: 'then' | 'else'
): void {
  db.prepare(
    `INSERT INTO if_grade_branch_routes (id, run_id, step_name, dimension, branch, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(crypto.randomUUID(), runId, stepName, dimension, branch, Date.now())
}

/** Logs a PR review submitted from Shopfloor against the run that produced the PR. */
export function recordPrReviewEvent(
  db: Database.Database,
  runId: string,
  decision: 'changes_requested' | 'approved'
): void {
  db.prepare(`INSERT INTO pr_review_events (id, run_id, decision, created_at) VALUES (?, ?, ?, ?)`).run(
    crypto.randomUUID(),
    runId,
    decision,
    Date.now()
  )
}
