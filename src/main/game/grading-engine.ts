import type Database from 'better-sqlite3'
import { missingProviderMessage } from '../providers/missing-provider'
import { providerRegistry } from '../providers/registry'
import type { DimensionGrade } from '../../shared/ipc-types'

export type { DimensionGrade }

interface GradeResultRow {
  id: string
  run_id: string
  dimension: string
  grade: string
  rationale: string
  trigger_action: string | null
  created_at: number
}

interface AgentMessageRow {
  role: string
  type: string
  content: string
  step_name: string
  timestamp: number
}

const VALID_GRADES = new Set(['A', 'B', 'C', 'D', 'F'])
const GRADE_RANK: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, F: 4 }

// Standard A-F ordering: true when `grade` is worse than `threshold`.
export function isGradeBelow(grade: string, threshold: string): boolean {
  const gradeRank = GRADE_RANK[grade] ?? GRADE_RANK.F
  const thresholdRank = GRADE_RANK[threshold] ?? GRADE_RANK.F
  return gradeRank > thresholdRank
}

// ---------------------------------------------------------------------------
// Transcript — reads a run's stored session transcript uniformly across
// every provider (SDK/REST agents and PTY-based ones alike), since
// agent_messages already captures both the same way.
// ---------------------------------------------------------------------------

export function buildTranscript(db: Database.Database, runId: string): string {
  const rows = db
    .prepare(
      `SELECT role, type, content, step_name, timestamp FROM agent_messages
       WHERE run_id = ? ORDER BY timestamp ASC`
    )
    .all(runId) as AgentMessageRow[]

  return rows.map((r) => `[${r.step_name}] ${r.role} (${r.type}): ${r.content}`).join('\n')
}

// ---------------------------------------------------------------------------
// gradeRun — pure orchestration: grading dimensions and their rubric (the
// dimension name itself; see ADR-006, there is no separate rubric field to
// override) are injected into the grading prompt at call time, never
// hand-written or cached.
// ---------------------------------------------------------------------------

function buildSystemPrompt(dimensions: string[]): string {
  return [
    'You are a grading agent for an AI coding pipeline. You will be given the full session',
    "transcript for a pipeline run. Grade the run independently on each of the dimensions",
    'listed below, on an A-F letter scale, using your own judgment of what each dimension',
    'name means in the context of a coding agent run.',
    '',
    'Dimensions to grade:',
    ...dimensions.map((d) => `- ${d}`),
    '',
    'Return ONLY valid JSON, no prose, in this exact shape:',
    '[{"dimension": string, "grade": "A"|"B"|"C"|"D"|"F", "rationale": string}, ...]',
    'Include exactly one entry per dimension listed above, in the same order.'
  ].join('\n')
}

export async function gradeRun(
  transcript: string,
  dimensions: string[],
  model: string
): Promise<DimensionGrade[]> {
  if (dimensions.length === 0) return []

  const onlineName = model.includes('/') ? model.slice(0, model.indexOf('/')) : model
  const provider = providerRegistry.get(onlineName)
  if (!provider) throw new Error(missingProviderMessage(onlineName))

  let raw = ''
  for await (const msg of provider.execute(
    {
      type: 'invoke-model',
      name: 'grading',
      model,
      system_prompt: buildSystemPrompt(dimensions)
    },
    {
      taskTitle: 'Grade pipeline run',
      taskDescription: transcript,
      runId: 'grading',
      worktreePath: process.cwd(),
      portEnv: {}
    }
  )) {
    if (msg.type === 'token') raw += msg.content
  }

  const cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim()
  const parsed = JSON.parse(cleaned) as Array<{ dimension?: string; grade?: string; rationale?: string }>

  return parsed
    .filter((p) => p.dimension != null && p.grade != null && VALID_GRADES.has(p.grade))
    .map((p) => ({
      dimension: p.dimension as string,
      grade: p.grade as string,
      rationale: p.rationale ?? ''
    }))
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

export function saveGradeResults(db: Database.Database, runId: string, grades: DimensionGrade[]): void {
  const insert = db.prepare(
    `INSERT INTO grade_results (id, run_id, dimension, grade, rationale, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
  const now = Date.now()
  for (const g of grades) {
    insert.run(crypto.randomUUID(), runId, g.dimension, g.grade, g.rationale, now)
  }
}

export function recordTriggerAction(
  db: Database.Database,
  runId: string,
  dimension: string,
  action: string
): void {
  db.prepare(
    `UPDATE grade_results SET trigger_action = ? WHERE run_id = ? AND dimension = ?`
  ).run(action, runId, dimension)
}

export function getGradesForRun(db: Database.Database, runId: string): DimensionGrade[] {
  const rows = db
    .prepare('SELECT * FROM grade_results WHERE run_id = ? ORDER BY created_at ASC')
    .all(runId) as GradeResultRow[]
  return rows.map((r) => ({ dimension: r.dimension, grade: r.grade, rationale: r.rationale }))
}

export interface GradeHistoryPoint {
  runId: string
  grade: string
  createdAt: number
}

// Oldest-first, so callers can render a left-to-right trend directly.
export function getGradeHistory(db: Database.Database, dimension: string, limit = 20): GradeHistoryPoint[] {
  const rows = db
    .prepare(
      `SELECT run_id, grade, created_at FROM grade_results WHERE dimension = ?
       ORDER BY created_at DESC LIMIT ?`
    )
    .all(dimension, limit) as Array<{ run_id: string; grade: string; created_at: number }>
  return rows.reverse().map((r) => ({ runId: r.run_id, grade: r.grade, createdAt: r.created_at }))
}

export function getMostRecentGradedRunId(db: Database.Database): string | null {
  const row = db
    .prepare('SELECT run_id FROM grade_results ORDER BY created_at DESC LIMIT 1')
    .get() as { run_id: string } | undefined
  return row?.run_id ?? null
}
