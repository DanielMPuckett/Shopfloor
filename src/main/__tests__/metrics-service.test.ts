import { describe, it, expect, beforeEach } from 'vitest'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'
import {
  resolveRunIdsForPipeline,
  computeEffectiveness,
  computeEfficiency,
  getPipelineMetrics
} from '../pipeline/metrics-service'

// ---------------------------------------------------------------------------
// M5-03 — a deliberately mixed rework/no-rework/held fixture, per spec AC #4
// ("confirmed against a pipeline with a deliberately mixed rework/no-rework
// run history") and the QA note ("Exercise spec AC #4 directly").
//
// Fixture (all in one project, one task each, all runs given
// `pipeline_name = 'default'` so `resolveRunIdsForPipeline` resolves them as
// belonging to the 'default' pipeline):
//   run-A: no rework, not merged.          step "build" + "test".
//   run-B: HAS rework (retry_task).        step "build" + "test".
//   run-C: no rework, merged, FLAGGED      step "build" only, tokens null
//          (confirmed suggestion) -> not held.   (provider didn't report usage).
//   run-D: no rework, merged, never        step "build" + "deploy".
//          flagged -> held.
// ---------------------------------------------------------------------------

function seedProjectAndTask(db: Database.Database): void {
  const now = Date.now()
  db.prepare(
    `INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('proj-1', 'p', '/proj-1', ?, ?)`
  ).run(now, now)
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
     VALUES ('task-1', 'proj-1', 't', '', 'pending', ?, ?)`
  ).run(now, now)
}

function seedRun(
  db: Database.Database,
  runId: string,
  startedAt: number,
  completedAt: number,
  pipelineName: string | null = 'default'
): void {
  db.prepare(
    `INSERT INTO runs (id, task_id, status, started_at, completed_at, pipeline_name) VALUES (?, 'task-1', 'success', ?, ?, ?)`
  ).run(runId, startedAt, completedAt, pipelineName)
}

function seedWaveStep(
  db: Database.Database,
  runId: string,
  stepName: string,
  durationMs: number,
  inputTokens: number | null,
  outputTokens: number | null
): void {
  db.prepare(
    `INSERT INTO wave_steps (id, run_id, step_name, step_type, status, input_tokens, output_tokens, duration_ms)
     VALUES (?, ?, ?, 'invoke-model', 'complete', ?, ?, ?)`
  ).run(`${runId}-${stepName}`, runId, stepName, inputTokens, outputTokens, durationMs)
}

describe('metrics-service: mixed rework/no-rework/held fixture', () => {
  let db: Database.Database

  beforeEach(() => {
    db = getDatabase(':memory:', 'project')
    seedProjectAndTask(db)

    // run-A: no rework, not merged.
    seedRun(db, 'run-A', 1000, 2000) // 1000ms
    seedWaveStep(db, 'run-A', 'build', 500, 100, 50)
    seedWaveStep(db, 'run-A', 'test', 500, 200, 100)

    // run-B: HAS rework (retry_task trigger-action).
    seedRun(db, 'run-B', 1000, 3000) // 2000ms
    seedWaveStep(db, 'run-B', 'build', 700, 150, 60)
    seedWaveStep(db, 'run-B', 'test', 1300, 300, 120)
    db.prepare(
      `INSERT INTO grade_results (id, run_id, dimension, grade, rationale, trigger_action, created_at)
       VALUES ('gr-1', 'run-B', 'spec_adherence', 'D', 'needs rework', 'retry_task', ?)`
    ).run(Date.now())

    // run-C: no rework, merged, flagged-and-confirmed -> NOT held. Provider
    // didn't report usage on its one step (tokens null = "unavailable").
    seedRun(db, 'run-C', 1000, 4000) // 3000ms
    seedWaveStep(db, 'run-C', 'build', 900, null, null)
    db.prepare(`INSERT INTO run_merges (run_id, merge_commit_sha, merged_at) VALUES ('run-C', 'sha-c', ?)`).run(
      Date.now()
    )
    db.prepare(
      `INSERT INTO held_after_merge_flags (id, run_id, source, status, rationale, created_at, resolved_at)
       VALUES ('flag-c', 'run-C', 'suggested', 'confirmed', 'reverted later', ?, ?)`
    ).run(Date.now(), Date.now())

    // run-D: no rework, merged, never flagged -> held.
    seedRun(db, 'run-D', 1000, 5000) // 4000ms
    seedWaveStep(db, 'run-D', 'build', 1000, 120, 70)
    seedWaveStep(db, 'run-D', 'deploy', 200, 10, 5)
    db.prepare(`INSERT INTO run_merges (run_id, merge_commit_sha, merged_at) VALUES ('run-D', 'sha-d', ?)`).run(
      Date.now()
    )
  })

  it('resolveRunIdsForPipeline returns every run with a matching pipeline_name', () => {
    const runIds = resolveRunIdsForPipeline(db, 'proj-1', 'default').sort()
    expect(runIds).toEqual(['run-A', 'run-B', 'run-C', 'run-D'])
  })

  it('resolveRunIdsForPipeline returns nothing for an unused pipeline name', () => {
    const runIds = resolveRunIdsForPipeline(db, 'proj-1', 'some-other-pipeline')
    expect(runIds).toEqual([])
  })

  it('computeEffectiveness: 3/4 no-rework, 1/2 held of the 2 merged runs', () => {
    const effectiveness = computeEffectiveness(db, ['run-A', 'run-B', 'run-C', 'run-D'])
    expect(effectiveness.runCount).toBe(4)
    expect(effectiveness.noReworkRate).toBeCloseTo(0.75)
    expect(effectiveness.mergedCount).toBe(2)
    expect(effectiveness.heldRate).toBeCloseTo(0.5)
    expect(effectiveness.flaggedRate).toBeCloseTo(0.5)
  })

  it('computeEffectiveness: empty run set returns nulls, not zeros', () => {
    const effectiveness = computeEffectiveness(db, [])
    expect(effectiveness).toEqual({ runCount: 0, noReworkRate: null, mergedCount: 0, heldRate: null, flaggedRate: null })
  })

  it('computeEfficiency: total/avg duration and token sums across all four runs', () => {
    const efficiency = computeEfficiency(db, ['run-A', 'run-B', 'run-C', 'run-D'])
    expect(efficiency.runCount).toBe(4)
    expect(efficiency.totalDurationMs).toBe(1000 + 2000 + 3000 + 4000)
    expect(efficiency.avgDurationMs).toBe((1000 + 2000 + 3000 + 4000) / 4)
    // run-C's step reported no usage, but others did — sum ignores the null
    // rows rather than treating them as 0.
    expect(efficiency.totalInputTokens).toBe(100 + 200 + 150 + 300 + 120 + 10)
    expect(efficiency.totalOutputTokens).toBe(50 + 100 + 60 + 120 + 70 + 5)
  })

  it('computeEfficiency: a run set where every wave_steps row has null tokens renders as unavailable, not 0', () => {
    const efficiency = computeEfficiency(db, ['run-C'])
    expect(efficiency.totalInputTokens).toBeNull()
    expect(efficiency.totalOutputTokens).toBeNull()
    // Duration is still known (wave_steps duration is independent of token
    // reporting) — run-level duration here comes from runs.started_at/completed_at.
    expect(efficiency.totalDurationMs).toBe(3000)
  })

  it('getPipelineMetrics: full pipeline-level + per-node aggregation, scoped correctly', () => {
    const metrics = getPipelineMetrics(db, 'proj-1', 'default')

    expect(metrics.pipelineName).toBe('default')
    expect(metrics.runCount).toBe(4)
    expect(metrics.effectiveness.noReworkRate).toBeCloseTo(0.75)
    expect(metrics.effectiveness.heldRate).toBeCloseTo(0.5)

    const byName = Object.fromEntries(metrics.nodes.map((n) => [n.stepName, n]))
    expect(Object.keys(byName).sort()).toEqual(['build', 'deploy', 'test'])

    // "build" ran in all 4 runs -> same effectiveness as the pipeline.
    expect(byName.build.effectiveness.runCount).toBe(4)
    expect(byName.build.effectiveness.noReworkRate).toBeCloseTo(0.75)

    // "test" only ran in run-A (no rework) and run-B (rework) -> 1/2.
    expect(byName.test.effectiveness.runCount).toBe(2)
    expect(byName.test.effectiveness.noReworkRate).toBeCloseTo(0.5)

    // "deploy" only ran in run-D (no rework, held) -> 1/1, and its own
    // held/flagged rate is scoped to runs that touched this node, not the
    // whole pipeline: deploy's only run (run-D) is held -> heldRate 1.
    expect(byName.deploy.effectiveness.runCount).toBe(1)
    expect(byName.deploy.effectiveness.noReworkRate).toBe(1)
    expect(byName.deploy.effectiveness.heldRate).toBe(1)
    // deploy's own token numbers are per-node (not the whole run's) —
    // run-D's "build" step tokens must NOT leak into "deploy"'s totals.
    expect(byName.deploy.efficiency.totalInputTokens).toBe(10)
    expect(byName.deploy.efficiency.totalOutputTokens).toBe(5)

    // No cross-pipeline node-type rollup: a second pipeline/project must not
    // contaminate these numbers (sanity-checked by the project scoping in
    // resolveRunIdsForPipeline — covered by its own dedicated test above).
  })

  it('getPipelineMetrics: an unknown/empty pipeline returns zeroed-out metrics, not an error', () => {
    const emptyDb = getDatabase(':memory:', 'project')
    const metrics = getPipelineMetrics(emptyDb, 'proj-empty', 'default')
    expect(metrics.runCount).toBe(0)
    expect(metrics.nodes).toEqual([])
    expect(metrics.effectiveness.noReworkRate).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Pipeline-attribution fix — the exact scenario the old project-wide proxy
// couldn't handle: two pipelines in the SAME project, each with its own run
// history, plus a pre-migration run with `pipeline_name IS NULL`.
// ---------------------------------------------------------------------------

describe('metrics-service: pipeline attribution — 2+ pipelines in one project', () => {
  let db: Database.Database

  beforeEach(() => {
    db = getDatabase(':memory:', 'project')
    seedProjectAndTask(db)

    // "build-pipeline": 2 runs, both no-rework.
    seedRun(db, 'bp-1', 1000, 2000, 'build-pipeline') // 1000ms
    seedWaveStep(db, 'bp-1', 'build', 500, 100, 50)
    seedRun(db, 'bp-2', 1000, 3000, 'build-pipeline') // 2000ms
    seedWaveStep(db, 'bp-2', 'build', 700, 150, 60)

    // "deploy-pipeline": 1 run, HAS rework.
    seedRun(db, 'dp-1', 1000, 5000, 'deploy-pipeline') // 4000ms
    seedWaveStep(db, 'dp-1', 'deploy', 1000, 10, 5)
    db.prepare(
      `INSERT INTO grade_results (id, run_id, dimension, grade, rationale, trigger_action, created_at)
       VALUES ('gr-dp1', 'dp-1', 'spec_adherence', 'D', 'needs rework', 'retry_task', ?)`
    ).run(Date.now())

    // Pre-migration run: pipeline_name IS NULL (created before v16 shipped).
    // Must never be attributed to either pipeline above.
    seedRun(db, 'legacy-1', 1000, 2000, null)
    seedWaveStep(db, 'legacy-1', 'build', 500, 999, 999)
  })

  it('resolveRunIdsForPipeline scopes strictly to the named pipeline', () => {
    expect(resolveRunIdsForPipeline(db, 'proj-1', 'build-pipeline').sort()).toEqual(['bp-1', 'bp-2'])
    expect(resolveRunIdsForPipeline(db, 'proj-1', 'deploy-pipeline')).toEqual(['dp-1'])
  })

  it('a NULL pipeline_name (pre-migration run) is excluded from every pipeline, not matched or crashed on', () => {
    expect(resolveRunIdsForPipeline(db, 'proj-1', 'build-pipeline')).not.toContain('legacy-1')
    expect(resolveRunIdsForPipeline(db, 'proj-1', 'deploy-pipeline')).not.toContain('legacy-1')
    // Not attributed to a literal empty-string/null pipelineName either —
    // there's no magic value that resolves it.
    expect(resolveRunIdsForPipeline(db, 'proj-1', '')).toEqual([])
  })

  it('getPipelineMetrics returns correct, independently-scoped numbers per pipeline', () => {
    const buildMetrics = getPipelineMetrics(db, 'proj-1', 'build-pipeline')
    expect(buildMetrics.runCount).toBe(2)
    expect(buildMetrics.effectiveness.noReworkRate).toBe(1) // both no-rework
    expect(buildMetrics.efficiency.totalDurationMs).toBe(1000 + 2000)
    // legacy-1's inflated 999/999 tokens must never leak into build-pipeline's totals.
    expect(buildMetrics.efficiency.totalInputTokens).toBe(100 + 150)
    expect(buildMetrics.efficiency.totalOutputTokens).toBe(50 + 60)

    const deployMetrics = getPipelineMetrics(db, 'proj-1', 'deploy-pipeline')
    expect(deployMetrics.runCount).toBe(1)
    expect(deployMetrics.effectiveness.noReworkRate).toBe(0) // its only run has rework
    expect(deployMetrics.efficiency.totalDurationMs).toBe(4000)
    expect(deployMetrics.efficiency.totalInputTokens).toBe(10)
    expect(deployMetrics.efficiency.totalOutputTokens).toBe(5)
  })
})
