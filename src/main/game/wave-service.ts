import type Database from 'better-sqlite3'
import type { AgentToolUse, WaveStep, WaveSummary, StepRunCount } from '../../shared/ipc-types'
import type { PortItem } from '../../shared/pipeline-types'
import type { ToolResult } from '../../shared/tools'
import { itemName } from '../../shared/item-types'

// ---------------------------------------------------------------------------
// Row types
// ---------------------------------------------------------------------------

interface WaveStepRow {
  id: string
  run_id: string
  step_name: string
  step_type: string
  status: string
  input_tokens: number | null
  output_tokens: number | null
  duration_ms: number | null
  started_at: number | null
  completed_at: number | null
  done_by: string | null
  result_json: string | null
  items_json: string | null
  tool_uses_json: string | null
}

interface RunTokenRow {
  run_id: string
  total_input: number | null
  total_output: number | null
}

// ---------------------------------------------------------------------------
// Mapper
// ---------------------------------------------------------------------------

function rowToWaveStep(row: WaveStepRow): WaveStep {
  return {
    id: row.id,
    runId: row.run_id,
    stepName: row.step_name,
    stepType: row.step_type,
    status: row.status as WaveStep['status'],
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    durationMs: row.duration_ms,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    doneBy: row.done_by === 'person' ? 'person' : undefined,
    result: row.result_json != null ? (JSON.parse(row.result_json) as ToolResult) : undefined,
    items: row.items_json != null ? (JSON.parse(row.items_json) as WaveStep['items']) : undefined,
    toolUses: row.tool_uses_json != null ? (JSON.parse(row.tool_uses_json) as AgentToolUse[]) : undefined
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function startWaveStep(
  db: Database.Database,
  runId: string,
  stepName: string,
  stepType: string
): string {
  const id = crypto.randomUUID()
  db.prepare(
    `INSERT INTO wave_steps (id, run_id, step_name, step_type, status, started_at)
     VALUES (?, ?, ?, ?, 'running', ?)`
  ).run(id, runId, stepName, stepType, Date.now())
  return id
}

/** Keeps what a tool's action measured in this step. */
export function saveStepResult(db: Database.Database, waveStepId: string, result: ToolResult): void {
  db.prepare('UPDATE wave_steps SET result_json = ? WHERE id = ?').run(JSON.stringify(result), waveStepId)
}

/** Adds one use of a tool by the step's agent to its record. */
export function recordToolUse(db: Database.Database, waveStepId: string, use: AgentToolUse): void {
  db.prepare("UPDATE wave_steps SET tool_uses_json = json_insert(COALESCE(tool_uses_json, '[]'), '$[#]', json(?)) WHERE id = ?").run(JSON.stringify(use), waveStepId)
}

/** Keeps what a step returned, in short: enough to show, however large the items are. */
export function saveStepItems(db: Database.Database, waveStepId: string, items: readonly PortItem[]): void {
  const short = items.slice(0, 100).map((item) => ({ type: item.type, name: itemName(item).slice(0, 200) }))
  db.prepare('UPDATE wave_steps SET items_json = ? WHERE id = ?').run(JSON.stringify(short), waveStepId)
}

export function completeWaveStep(
  db: Database.Database,
  waveStepId: string,
  success: boolean,
  inputTokens: number | null,
  outputTokens: number | null
): void {
  const now = Date.now()
  const row = db
    .prepare('SELECT started_at FROM wave_steps WHERE id = ?')
    .get(waveStepId) as { started_at: number | null } | undefined

  const durationMs = row?.started_at != null ? now - row.started_at : null
  const status = success ? 'complete' : 'failed'

  db.prepare(
    `UPDATE wave_steps
     SET status = ?, completed_at = ?, duration_ms = ?, input_tokens = ?, output_tokens = ?
     WHERE id = ?`
  ).run(status, now, durationMs, inputTokens, outputTokens, waveStepId)
}

/**
 * Marks a wave step as blocked — used by the human-gate executor while it's
 * awaiting the developer's approve/reject decision. completeWaveStep() later
 * transitions it to 'complete'/'failed' once the decision resolves.
 */
export function blockWaveStep(db: Database.Database, waveStepId: string): void {
  db.prepare(`UPDATE wave_steps SET status = 'blocked' WHERE id = ?`).run(waveStepId)
}

/** Ends a step that a person took over while it ran. It neither finished nor failed. */
export function interruptWaveStep(db: Database.Database, waveStepId: string): void {
  const now = Date.now()
  db.prepare(
    `UPDATE wave_steps SET status = 'blocked', completed_at = ?, duration_ms = ? - started_at WHERE id = ?`
  ).run(now, now, waveStepId)
}

/** Records a step that a person did themselves, from when they took over. */
export function recordPersonStep(
  db: Database.Database,
  runId: string,
  stepName: string,
  stepType: string,
  passed: boolean,
  startedAt: number
): void {
  const now = Date.now()
  db.prepare(
    `INSERT INTO wave_steps (id, run_id, step_name, step_type, status, started_at, completed_at, duration_ms, done_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'person')`
  ).run(crypto.randomUUID(), runId, stepName, stepType, passed ? 'complete' : 'failed', startedAt, now, now - startedAt)
}

export function getWaveSteps(db: Database.Database, runId: string): WaveStep[] {
  const rows = db
    .prepare('SELECT * FROM wave_steps WHERE run_id = ? ORDER BY started_at ASC')
    .all(runId) as WaveStepRow[]
  return rows.map(rowToWaveStep)
}

/**
 * Returns wave steps from the last `limit` successful runs for a project,
 * used by the recommendation engine to detect patterns across waves.
 */
export function getRecentWaveStepsForProject(
  db: Database.Database,
  projectId: string,
  limit = 3
): WaveStep[] {
  const rows = db
    .prepare(
      `SELECT ws.*
       FROM wave_steps ws
       JOIN runs r ON r.id = ws.run_id
       JOIN tasks t ON t.id = r.task_id
       WHERE t.project_id = ? AND r.status = 'success'
       ORDER BY r.completed_at DESC, ws.started_at ASC
       LIMIT ?`
    )
    .all(projectId, limit * 20) as WaveStepRow[] // over-fetch; caller gets steps for last N runs
  return rows.map(rowToWaveStep)
}

/**
 * M3-02: which non-terminal runs of `taskId` are currently at or past
 * `stepName` — i.e. that step's own `wave_steps` row has actually started
 * for them (`started_at IS NOT NULL`), regardless of whether it's still
 * running or has already completed/failed/blocked for that run. This is
 * the read-side data a Hub-style view needs to show "N runs" on a step when
 * the same pipeline is running concurrently (M3-02's AC) — it doesn't
 * decide how that's rendered, just what the underlying counts/run ids are.
 * Scoped by `taskId` (not projectId): "the same pipeline running twice
 * concurrently" is multiple runs of the same task, resubmitted — a step
 * count across every run of every task in the project would conflate
 * unrelated pipelines that just happen to share a step name.
 */
export function getActiveRunsAtOrPastStep(
  db: Database.Database,
  taskId: string,
  stepName: string
): StepRunCount[] {
  const rows = db
    .prepare(
      `SELECT ws.run_id as run_id, ws.status as status
       FROM wave_steps ws
       JOIN runs r ON r.id = ws.run_id
       WHERE r.task_id = ?
         AND ws.step_name = ?
         AND ws.started_at IS NOT NULL
         AND r.status IN ('pending', 'running')
       ORDER BY ws.started_at ASC`
    )
    .all(taskId, stepName) as Array<{ run_id: string; status: string }>
  return rows.map((row) => ({ runId: row.run_id, status: row.status as WaveStep['status'] }))
}

export function getWaveSummary(
  db: Database.Database,
  runId: string,
  projectId: string,
  pipelineName: string
): WaveSummary {
  const steps = getWaveSteps(db, runId)

  const totalInput = steps.reduce<number | null>((acc, s) => {
    if (s.inputTokens == null) return acc
    return (acc ?? 0) + s.inputTokens
  }, null)

  const totalOutput = steps.reduce<number | null>((acc, s) => {
    if (s.outputTokens == null) return acc
    return (acc ?? 0) + s.outputTokens
  }, null)

  // Find the most recent prior run for the same project+pipeline combination
  const prevRun = db
    .prepare(
      `SELECT r.id as run_id,
              SUM(ws.input_tokens) as total_input,
              SUM(ws.output_tokens) as total_output
       FROM runs r
       JOIN tasks t ON r.task_id = t.id
       JOIN wave_steps ws ON ws.run_id = r.id
       WHERE t.project_id = ?
         AND r.id != ?
         AND r.status = 'success'
       GROUP BY r.id
       ORDER BY r.completed_at DESC
       LIMIT 1`
    )
    .get(projectId, runId) as RunTokenRow | undefined

  // Filter by pipeline is not stored on runs yet — use project-level as proxy
  void pipelineName

  const previousWave =
    prevRun != null
      ? { totalInputTokens: prevRun.total_input, totalOutputTokens: prevRun.total_output }
      : null

  return {
    runId,
    totalInputTokens: totalInput,
    totalOutputTokens: totalOutput,
    steps,
    previousWave
  }
}
