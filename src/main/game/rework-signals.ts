import type Database from 'better-sqlite3'

// ---------------------------------------------------------------------------
// M5-01: hadRework rollup.
//
// `hadRework` is deliberately NOT a stored column anywhere — it's derived on
// read from the three independent signals below, so it can never drift from
// its sources (the alternative — a cached column someone forgets to update
// at one of the three write sites — is exactly the kind of bug this avoids).
//
// The three signals, and where each one is (or will be) written:
//   1. `retry_task` trigger-action — already persisted today via
//      grading-engine.ts's `recordTriggerAction` (`grade_results.trigger_action
//      = 'retry_task'`). No schema change needed for this one.
//   2. A human-gate (or PR-review) rejection/edit decision against the run —
//      either `run_pauses.decision = 'reject'` (migration v13; not yet
//      written by runner.ts — see that migration's TODO) or a
//      `pr_review_events` row with `decision = 'changes_requested'`
//      (migration v13; not yet written by the future PR-review IPC path).
//   3. An `if-grade-below` step routing the run to its `then_pipeline`
//      (remediation/failure) branch — `if_grade_branch_routes.branch = 'then'`
//      (migration v13; not yet written by runner.ts — see that migration's
//      TODO).
//
// Until the write call-sites above are wired in later phases, every run will
// read back `hadRework: false` unless it already has a `retry_task`
// trigger-action recorded — that's expected and correct: there's nothing to
// roll up yet.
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
