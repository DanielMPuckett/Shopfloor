import type Database from 'better-sqlite3'
import { getHadRework } from '../game/rework-signals'
import { isHeldAfterMerge } from '../game/held-after-merge'

// ---------------------------------------------------------------------------
// M5-03 — effectiveness/efficiency metrics, per pipeline and per node within
// a pipeline.
//
// Effectiveness: % of runs with `hadRework: false` (M5-01's `getHadRework`,
// Phase 0), and — among merged runs — % "held" (never flagged-and-confirmed
// as reverted) vs. % flagged-and-confirmed after merge (M5-02's
// `isHeldAfterMerge`, the canonical "held" read; never hand-roll the
// `held_after_merge_flags` status filter here).
//
// Efficiency: time per run (`runs.started_at`/`completed_at`), raw
// token/usage numbers per run (`wave_steps.input_tokens`/`output_tokens`).
// `null` means "unavailable" (no run reported usage / provider not yet
// instrumented) — never 0, matching `wave-service.ts`'s `getWaveSummary`
// null-accumulator precedent for the same reason.
//
// *** "Which pipeline produced this run" — resolved ***
// `runs.pipeline_name` (migration v16, database-developer-phase1) is now
// written at run-insert time by `runner.ts`'s `submitRun` (both the
// immediate-start and queued-run INSERTs). `resolveRunIdsForPipeline` below
// filters on it directly — no more project-wide proxy. Runs created before
// v16 have `pipeline_name IS NULL` and are correctly excluded from every
// pipeline's count (an exact `= ?` comparison never matches NULL in SQLite).
// ---------------------------------------------------------------------------

export interface EffectivenessMetrics {
  runCount: number
  /** Fraction (0..1) of `runCount` with `hadRework: false`. `null` if `runCount === 0`. */
  noReworkRate: number | null
  /** How many of these runs have a persisted merge commit (`run_merges`). */
  mergedCount: number
  /**
   * Fraction (0..1) of `mergedCount` that are currently held — i.e.
   * `isHeldAfterMerge` is false (never flagged, or a flag exists but is only
   * 'pending'/'rejected', which `isHeldAfterMerge` correctly treats as
   * not-held). `null` if `mergedCount === 0` (nothing merged yet to judge).
   */
  heldRate: number | null
  /** Complement of `heldRate` — fraction flagged-and-confirmed (or manually flagged) as reverted after merge. `null` under the same condition as `heldRate`. */
  flaggedRate: number | null
}

export interface EfficiencyMetrics {
  runCount: number
  avgDurationMs: number | null
  totalDurationMs: number | null
  totalInputTokens: number | null
  totalOutputTokens: number | null
}

export interface NodeMetrics {
  stepName: string
  effectiveness: EffectivenessMetrics
  efficiency: EfficiencyMetrics
}

export interface PipelineMetrics {
  pipelineName: string
  runCount: number
  effectiveness: EffectivenessMetrics
  efficiency: EfficiencyMetrics
  nodes: NodeMetrics[]
}

// ---------------------------------------------------------------------------
// Run resolution
// ---------------------------------------------------------------------------

/**
 * Resolves every run id belonging to `pipelineName` within `projectId`.
 *
 * Scoped with a real `runs.pipeline_name = ?` filter (migration v16). Runs
 * with `pipeline_name IS NULL` (pre-migration history) never match any
 * `pipelineName` value — excluded from every pipeline's count rather than
 * crashing or being silently counted in all of them.
 */
export function resolveRunIdsForPipeline(
  db: Database.Database,
  projectId: string,
  pipelineName: string
): string[] {
  const rows = db
    .prepare(
      `SELECT r.id as id FROM runs r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ? AND r.pipeline_name = ?`
    )
    .all(projectId, pipelineName) as Array<{ id: string }>
  return rows.map((r) => r.id)
}

// ---------------------------------------------------------------------------
// Effectiveness
// ---------------------------------------------------------------------------

export function computeEffectiveness(db: Database.Database, runIds: string[]): EffectivenessMetrics {
  const runCount = runIds.length
  if (runCount === 0) {
    return { runCount: 0, noReworkRate: null, mergedCount: 0, heldRate: null, flaggedRate: null }
  }

  const noReworkCount = runIds.filter((id) => !getHadRework(db, id)).length

  const placeholders = runIds.map(() => '?').join(',')
  const mergedRows = db
    .prepare(`SELECT run_id FROM run_merges WHERE run_id IN (${placeholders})`)
    .all(...runIds) as Array<{ run_id: string }>
  const mergedIds = mergedRows.map((r) => r.run_id)
  const mergedCount = mergedIds.length
  const heldCount = mergedIds.filter((id) => !isHeldAfterMerge(db, id)).length

  return {
    runCount,
    noReworkRate: noReworkCount / runCount,
    mergedCount,
    heldRate: mergedCount > 0 ? heldCount / mergedCount : null,
    flaggedRate: mergedCount > 0 ? (mergedCount - heldCount) / mergedCount : null
  }
}

// ---------------------------------------------------------------------------
// Efficiency
// ---------------------------------------------------------------------------

interface RunTimingRow {
  id: string
  started_at: number | null
  completed_at: number | null
}

interface TokenRow {
  input_tokens: number | null
  output_tokens: number | null
}

/** Sums a column, treating every-row-null as "unavailable" (null), never 0. */
function sumOrUnavailable(values: Array<number | null>): number | null {
  return values.reduce<number | null>((acc, v) => (v == null ? acc : (acc ?? 0) + v), null)
}

export function computeEfficiency(db: Database.Database, runIds: string[]): EfficiencyMetrics {
  const runCount = runIds.length
  if (runCount === 0) {
    return { runCount: 0, avgDurationMs: null, totalDurationMs: null, totalInputTokens: null, totalOutputTokens: null }
  }

  const placeholders = runIds.map(() => '?').join(',')

  const runRows = db
    .prepare(`SELECT id, started_at, completed_at FROM runs WHERE id IN (${placeholders})`)
    .all(...runIds) as RunTimingRow[]
  const durations = runRows
    .filter((r) => r.started_at != null && r.completed_at != null)
    .map((r) => (r.completed_at as number) - (r.started_at as number))
  const totalDurationMs = durations.length > 0 ? durations.reduce((a, b) => a + b, 0) : null
  const avgDurationMs = durations.length > 0 ? (totalDurationMs as number) / durations.length : null

  const tokenRows = db
    .prepare(`SELECT input_tokens, output_tokens FROM wave_steps WHERE run_id IN (${placeholders})`)
    .all(...runIds) as TokenRow[]
  const totalInputTokens = sumOrUnavailable(tokenRows.map((r) => r.input_tokens))
  const totalOutputTokens = sumOrUnavailable(tokenRows.map((r) => r.output_tokens))

  return { runCount, avgDurationMs, totalDurationMs, totalInputTokens, totalOutputTokens }
}

/**
 * Per-node efficiency: unlike `computeEfficiency` (whole-run timing), node
 * timing/tokens come from `wave_steps` rows for that specific `stepName`
 * only — a node's own duration/tokens, not the whole run's.
 */
function computeNodeEfficiency(db: Database.Database, runIds: string[], stepName: string): EfficiencyMetrics {
  if (runIds.length === 0) {
    return { runCount: 0, avgDurationMs: null, totalDurationMs: null, totalInputTokens: null, totalOutputTokens: null }
  }

  const placeholders = runIds.map(() => '?').join(',')
  const rows = db
    .prepare(
      `SELECT duration_ms, input_tokens, output_tokens FROM wave_steps WHERE run_id IN (${placeholders}) AND step_name = ?`
    )
    .all(...runIds, stepName) as Array<{ duration_ms: number | null; input_tokens: number | null; output_tokens: number | null }>

  const durations = rows.filter((r) => r.duration_ms != null).map((r) => r.duration_ms as number)
  const totalDurationMs = durations.length > 0 ? durations.reduce((a, b) => a + b, 0) : null
  const avgDurationMs = durations.length > 0 ? (totalDurationMs as number) / durations.length : null

  const totalInputTokens = sumOrUnavailable(rows.map((r) => r.input_tokens))
  const totalOutputTokens = sumOrUnavailable(rows.map((r) => r.output_tokens))

  return { runCount: rows.length, avgDurationMs, totalDurationMs, totalInputTokens, totalOutputTokens }
}

// ---------------------------------------------------------------------------
// Per-node aggregation
// ---------------------------------------------------------------------------

/**
 * Per node within the pipeline's own run history — scoped to `runIds`
 * (already resolved to this pipeline), never rolled up across pipelines.
 */
function getNodeMetrics(db: Database.Database, runIds: string[]): NodeMetrics[] {
  if (runIds.length === 0) return []

  const placeholders = runIds.map(() => '?').join(',')
  const stepNameRows = db
    .prepare(`SELECT DISTINCT step_name FROM wave_steps WHERE run_id IN (${placeholders})`)
    .all(...runIds) as Array<{ step_name: string }>

  return stepNameRows.map(({ step_name: stepName }) => {
    const runIdsForNodeRows = db
      .prepare(`SELECT DISTINCT run_id FROM wave_steps WHERE run_id IN (${placeholders}) AND step_name = ?`)
      .all(...runIds, stepName) as Array<{ run_id: string }>
    const runIdsForNode = runIdsForNodeRows.map((r) => r.run_id)

    return {
      stepName,
      effectiveness: computeEffectiveness(db, runIdsForNode),
      efficiency: computeNodeEfficiency(db, runIds, stepName)
    }
  })
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export function getPipelineMetrics(
  db: Database.Database,
  projectId: string,
  pipelineName: string
): PipelineMetrics {
  const runIds = resolveRunIdsForPipeline(db, projectId, pipelineName)
  return {
    pipelineName,
    runCount: runIds.length,
    effectiveness: computeEffectiveness(db, runIds),
    efficiency: computeEfficiency(db, runIds),
    nodes: getNodeMetrics(db, runIds)
  }
}
