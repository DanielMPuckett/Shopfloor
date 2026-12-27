import type Database from 'better-sqlite3'
import type { BrowserWindow } from 'electron'
import type { ShopfloorConfig } from '../../shared/pipeline-types'
import type { DimensionGrade } from '../../shared/ipc-types'
import { submitRun } from './runner'
import { buildTranscript, gradeRun, saveGradeResults } from '../game/grading-engine'

// ---------------------------------------------------------------------------
// M5-09 — Evaluation matrix: runs a pipeline once per candidate model (M5-08's
// picker), each genuinely overridden via M5-07's `modelOverride`, through the
// real `submitRun`/run-limit/queue machinery — no exempt lane. Reports
// quality/time/usage per model. See the module's own section comments below
// for the worktree-disposal guarantee and the Hub/Board-exclusion mechanism.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Hub/Board exclusion — originally a title-prefix marker convention (see
// `database-developer-phase1.md`'s migration v16 TODO for the full history),
// now the real `tasks.is_evaluation` column added in that migration.
//
// `runs` has no `project_id` of its own (every run-limit/queue query joins
// through `tasks` for project scoping — see run-concurrency-service.ts) and
// `tasks.status` is a narrow TS union (`'pending' | 'running' | 'success' |
// 'failed'`, shared/ipc-types.ts) that the Hub/Board's own queries and
// renderer components switch over. An evaluation run's task MUST belong to
// the real project (so it genuinely counts against that project's run-limit,
// per AC #8) — it cannot live in a separate project or carry a non-standard
// `status` value without widening that union everywhere it's read.
//
// Each evaluation task is inserted with `is_evaluation = 1`, and
// `handlers.ts`'s `tasks:list` handler (the one query every Hub/Board screen
// goes through to list a project's tasks) filters `WHERE is_evaluation = 0`
// server-side. `tasks.title` is now a normal, human-readable title — no
// reserved marker needed.
// ---------------------------------------------------------------------------

export interface EvaluationModelResult {
  model: string
  runId: string
  status: 'success' | 'failed'
  error: string | null
  /** Whole-run duration in ms (`runs.completed_at - runs.started_at`), or
   *  `null` if either timestamp is unavailable (e.g. the run never started). */
  durationMs: number | null
  /** Raw token totals from `wave_steps` for this run — `null` means
   *  "unavailable" (no step for this run reported usage), never 0, matching
   *  `metrics-service.ts`'s own convention for the same reason. */
  inputTokens: number | null
  outputTokens: number | null
  /** Existing grading-dimension results (`gradeRun`/`grade_results`),
   *  computed against this run's own transcript. Empty when the pipeline has
   *  no `invoke-model` step to grade with, or no dimensions are configured —
   *  never fabricated. */
  grades: DimensionGrade[]
}

export interface EvaluationRunResult {
  pipelineName: string
  results: EvaluationModelResult[]
}

export interface RunEvaluationParams {
  db: Database.Database
  globalDb: Database.Database
  win: BrowserWindow
  projectId: string
  projectPath: string
  config: ShopfloorConfig
  pipelineName: string
  /** Candidate models (`{provider}/{model}` ids, per M5-08's picker). Must
   *  contain at least 2 — a single-model "evaluation" isn't a comparison. */
  models: string[]
}

interface RunTerminalRow {
  status: string
  started_at: number | null
  completed_at: number | null
  error: string | null
}

/** Polls `runs.status` until it reaches a terminal state — the same
 *  polling idiom `graph-runner.test.ts`'s own `waitForRunTerminal` helper
 *  already uses, promoted here to production code since the orchestrator
 *  (unlike a renderer, which gets `RUN_COMPLETED`/`RUN_FAILED` pushed to it)
 *  has no event stream of its own to await — `submitRun` fires
 *  `executePipeline` without returning a promise that resolves on
 *  completion. */
async function waitForRunTerminal(
  db: Database.Database,
  runId: string,
  timeoutMs = 10 * 60 * 1000
): Promise<RunTerminalRow> {
  const start = Date.now()
  for (;;) {
    const row = db
      .prepare('SELECT status, started_at, completed_at, error FROM runs WHERE id = ?')
      .get(runId) as RunTerminalRow | undefined
    if (row != null && (row.status === 'success' || row.status === 'failed')) return row
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for evaluation run "${runId}" to reach a terminal status`)
    }
    await new Promise((resolve) => setTimeout(resolve, 15))
  }
}

/** Sums a column, treating every-row-null as "unavailable" (null), never 0 —
 *  same convention `metrics-service.ts`'s own `sumOrUnavailable` uses. */
function sumOrUnavailable(values: Array<number | null>): number | null {
  return values.reduce<number | null>((acc, v) => (v == null ? acc : (acc ?? 0) + v), null)
}

/**
 * The model used to grade quality for every row in the comparison — the
 * pipeline's own first `invoke-model` step's *authored* model (never the
 * override), read straight from `config`, exactly the same selection
 * `runner.ts`'s `maybeRunAutomaticGrading`/`if-grade-below` branch already
 * use. Deliberately NOT the model under evaluation for that row: grading
 * every model's run with a fixed, consistent judge is what makes the grades
 * comparable across rows — a model grading its own output would be a
 * conflict of interest the comparison view has no way to account for.
 */
function resolveGradingModel(config: ShopfloorConfig, pipelineName: string): string | undefined {
  const step = config.pipelines[pipelineName]?.steps.find((s) => s.type === 'invoke-model') as
    | { model?: string }
    | undefined
  return step?.model
}

async function runOneModelEvaluation(
  params: RunEvaluationParams,
  model: string,
  gradingModel: string | undefined,
  dimensionNames: string[]
): Promise<EvaluationModelResult> {
  const { db, globalDb, win, projectId, projectPath, config, pipelineName } = params

  // A dedicated, throwaway task per model/run — never reused, never surfaced
  // as a real production order. `is_evaluation = 1` is what
  // `handlers.ts`'s `tasks:list` filters on to keep it off the Hub/Board.
  const taskId = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at, is_evaluation)
     VALUES (?, ?, ?, '', 'pending', ?, ?, 1)`
  ).run(taskId, projectId, `${pipelineName} — ${model}`, now, now)

  // Through the real submitRun/run-limit/queue machinery — no exempt lane.
  // At or over the project's run limit this queues exactly like any other
  // run (M3-02's existing enforcement in submitRun itself); nothing here
  // bypasses or special-cases that path.
  const { runId } = await submitRun({
    db,
    globalDb,
    win,
    projectId,
    projectPath,
    taskId,
    config,
    pipelineName,
    modelOverride: model,
    // Changes-requested fix (post-M5-09 review): this is a throwaway
    // comparison run, not a real one — see `PipelineContext.isEvaluation`
    // for exactly what this gates (branch/PR push, quest/mastery rewards,
    // recommendations, the automatic trigger orchestrator). Grading above
    // and in `runOneModelEvaluation` is untouched by this flag.
    isEvaluation: true
  })

  const runRow = await waitForRunTerminal(db, runId)

  const durationMs =
    runRow.started_at != null && runRow.completed_at != null ? runRow.completed_at - runRow.started_at : null

  const tokenRows = db
    .prepare('SELECT input_tokens, output_tokens FROM wave_steps WHERE run_id = ?')
    .all(runId) as Array<{ input_tokens: number | null; output_tokens: number | null }>
  const inputTokens = sumOrUnavailable(tokenRows.map((r) => r.input_tokens))
  const outputTokens = sumOrUnavailable(tokenRows.map((r) => r.output_tokens))

  // Quality: grade this run's own transcript on the pipeline's existing
  // grading dimensions, with the fixed judge model resolved once up front —
  // never derived/estimated from another row. Only graded on a successful
  // run with both a judge model and at least one dimension configured;
  // otherwise this row's `grades` is honestly empty, never fabricated.
  let grades: DimensionGrade[] = []
  if (runRow.status === 'success' && gradingModel != null && dimensionNames.length > 0) {
    try {
      const transcript = buildTranscript(db, runId)
      grades = await gradeRun(transcript, dimensionNames, gradingModel)
      saveGradeResults(db, runId, grades)
    } catch {
      // Non-fatal — a grading failure must never hide this model's
      // genuinely-collected time/usage numbers from the comparison.
      grades = []
    }
  }

  return {
    model,
    runId,
    status: runRow.status === 'success' ? 'success' : 'failed',
    error: runRow.error,
    durationMs,
    inputTokens,
    outputTokens,
    grades
  }
}

/**
 * Runs `params.pipelineName` once per model in `params.models`, each
 * genuinely overridden (M5-07), through the real run-limit/queue machinery.
 * All models are submitted concurrently (not sequentially) so a run-limit
 * lower than `models.length` genuinely exercises the queue — this is also
 * what the starvation-check test (QA note on spec AC #8) depends on: a real
 * run submitted alongside these must queue and start in the same FIFO order
 * as everything else, since nothing here gives an evaluation run priority or
 * a reserved slot.
 */
export async function runEvaluation(params: RunEvaluationParams): Promise<EvaluationRunResult> {
  const { config, pipelineName, models } = params
  if (models.length < 2) {
    throw new Error('Evaluation requires at least 2 selected models to compare')
  }

  const gradingModel = resolveGradingModel(config, pipelineName)
  const dimensionNames = config.improvement_loop.dimensions.map((d) => d.name)

  const results = await Promise.all(
    models.map((model) => runOneModelEvaluation(params, model, gradingModel, dimensionNames))
  )

  return { pipelineName, results }
}
