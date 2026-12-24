import { mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { CronExpressionParser } from 'cron-parser'
import type { ShopfloorConfig, ImprovementDimension } from '../../shared/pipeline-types'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import { providerRegistry } from '../providers/registry'
import { isGradeBelow, recordTriggerAction, type DimensionGrade } from './grading-engine'

type Triggers = ShopfloorConfig['improvement_loop']['triggers']

export interface ImprovementState {
  runsSinceGrade: number
  lastAutoGradeAt: number | null
}

// ---------------------------------------------------------------------------
// State bookkeeping — one row per project in `improvement_state`.
// ---------------------------------------------------------------------------

export function getImprovementState(db: Database.Database, projectId: string): ImprovementState {
  const row = db
    .prepare('SELECT runs_since_grade, last_auto_grade_at FROM improvement_state WHERE project_id = ?')
    .get(projectId) as { runs_since_grade: number; last_auto_grade_at: number | null } | undefined
  if (row == null) return { runsSinceGrade: 0, lastAutoGradeAt: null }
  return { runsSinceGrade: row.runs_since_grade, lastAutoGradeAt: row.last_auto_grade_at }
}

function upsertState(db: Database.Database, projectId: string, runsSinceGrade: number, lastAutoGradeAt: number | null): void {
  db.prepare(
    `INSERT INTO improvement_state (project_id, runs_since_grade, last_auto_grade_at)
     VALUES (?, ?, ?)
     ON CONFLICT(project_id) DO UPDATE SET runs_since_grade = excluded.runs_since_grade,
       last_auto_grade_at = excluded.last_auto_grade_at`
  ).run(projectId, runsSinceGrade, lastAutoGradeAt)
}

export function recordRunCompleted(db: Database.Database, projectId: string): ImprovementState {
  const state = getImprovementState(db, projectId)
  const next = { runsSinceGrade: state.runsSinceGrade + 1, lastAutoGradeAt: state.lastAutoGradeAt }
  upsertState(db, projectId, next.runsSinceGrade, next.lastAutoGradeAt)
  return next
}

export function recordAutoGrade(db: Database.Database, projectId: string, now: number): void {
  upsertState(db, projectId, 0, now)
}

// ---------------------------------------------------------------------------
// Trigger condition evaluation — pure given state/config/now.
// ---------------------------------------------------------------------------

function isScheduleDue(schedule: string, lastAutoGradeAt: number | null, now: number): boolean {
  if (lastAutoGradeAt == null) return true
  try {
    const interval = CronExpressionParser.parse(schedule, { currentDate: new Date(lastAutoGradeAt), tz: 'UTC' })
    return interval.next().getTime() <= now
  } catch {
    return false
  }
}

export function isTriggerConditionMet(triggers: Triggers, state: ImprovementState, now: number): boolean {
  if (triggers.after_every === true) return true
  if (triggers.every_n != null && state.runsSinceGrade >= triggers.every_n) return true
  if (triggers.schedule != null && isScheduleDue(triggers.schedule, state.lastAutoGradeAt, now)) return true
  return false
}

export function isBackoffSatisfied(triggers: Triggers, lastAutoGradeAt: number | null, now: number): boolean {
  const minIntervalMinutes = triggers.backoff?.min_interval_minutes
  if (minIntervalMinutes == null || lastAutoGradeAt == null) return true
  return now - lastAutoGradeAt >= minIntervalMinutes * 60 * 1000
}

export function shouldAutoTrigger(triggers: Triggers, state: ImprovementState, now: number): boolean {
  return isTriggerConditionMet(triggers, state, now) && isBackoffSatisfied(triggers, state.lastAutoGradeAt, now)
}

// ---------------------------------------------------------------------------
// Trigger actions — rewrite_skill / retry_task / notify_user.
// ---------------------------------------------------------------------------

export interface TriggerActionContext {
  db: Database.Database
  win: { webContents: { send: (channel: string, ...args: unknown[]) => void } }
  projectId: string
  projectPath: string
  runId: string
  taskId: string
  model: string
  resubmitRun: (taskId: string, pipelineName: string) => Promise<{ runId: string }>
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
}

async function rewriteSkill(ctx: TriggerActionContext, grade: DimensionGrade): Promise<void> {
  const onlineName = ctx.model.includes('/') ? ctx.model.slice(0, ctx.model.indexOf('/')) : ctx.model
  const provider = providerRegistry.get(onlineName)
  if (provider == null) return

  const prompt = [
    `A pipeline run was graded "${grade.grade}" on the dimension "${grade.dimension}".`,
    `Rationale: ${grade.rationale}`,
    '',
    'Rewrite the skill instructions for this dimension to address the rationale above.',
    'Return ONLY the new skill file content (markdown), no commentary.'
  ].join('\n')

  let content = ''
  for await (const msg of provider.execute(
    { type: 'invoke-model', name: 'rewrite-skill', model: ctx.model, system_prompt: prompt },
    { taskTitle: 'Rewrite skill', taskDescription: grade.rationale, runId: ctx.runId, worktreePath: ctx.projectPath, portEnv: {} }
  )) {
    if (msg.type === 'token') content += msg.content
  }
  if (content.trim() === '') return

  const skillDir = join(ctx.projectPath, '.claude', 'skills', slugify(grade.dimension))
  mkdirSync(skillDir, { recursive: true })
  writeFileSync(join(skillDir, 'SKILL.md'), content, 'utf8')
}

async function retryTask(ctx: TriggerActionContext): Promise<void> {
  await ctx.resubmitRun(ctx.taskId, 'default')
}

function notifyUser(ctx: TriggerActionContext, grade: DimensionGrade): void {
  const id = crypto.randomUUID()
  const now = Date.now()
  const suggestedAction = `Dimension "${grade.dimension}" graded ${grade.grade}: ${grade.rationale}`
  ctx.db
    .prepare(
      `INSERT INTO notifications (id, project_id, run_id, dimension, grade, suggested_action, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, ctx.projectId, ctx.runId, grade.dimension, grade.grade, suggestedAction, now)

  ctx.win.webContents.send(IPC_CHANNELS.IMPROVEMENT_NOTIFICATION_CREATED, {
    id,
    runId: ctx.runId,
    dimension: grade.dimension,
    grade: grade.grade,
    suggestedAction,
    createdAt: now
  })
}

export async function dispatchTriggerActions(
  ctx: TriggerActionContext,
  dimensions: ImprovementDimension[],
  grades: DimensionGrade[]
): Promise<void> {
  for (const grade of grades) {
    const dimension = dimensions.find((d) => d.name === grade.dimension)
    if (dimension?.trigger_rewrite_below == null) continue
    if (!isGradeBelow(grade.grade, dimension.trigger_rewrite_below)) continue

    for (const action of dimension.on_trigger ?? []) {
      if (action === 'rewrite_skill') await rewriteSkill(ctx, grade)
      else if (action === 'retry_task') await retryTask(ctx)
      else if (action === 'notify_user') notifyUser(ctx, grade)
      recordTriggerAction(ctx.db, ctx.runId, grade.dimension, action)
    }
  }
}
