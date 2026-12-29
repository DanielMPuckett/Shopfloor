import { join } from 'path'
import type Database from 'better-sqlite3'
import { CronExpressionParser } from 'cron-parser'
import { sendToWindow } from '../send-to-window'
import type { ShopfloorConfig, ImprovementDimension } from '../../shared/pipeline-types'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import { providerRegistry } from '../providers/registry'
import { isGradeBelow, recordTriggerAction, type DimensionGrade } from './grading-engine'
import { createRewriteSkillProposal } from './rewrite-skill-proposals'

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
  // M5-10: needed so `rewriteSkill` can check whether the dimension it's
  // about to propose a rewrite for is governed by a locked rule, without
  // re-parsing the pipeline config from disk.
  config: ShopfloorConfig
  resubmitRun: (taskId: string, pipelineName: string) => Promise<{ runId: string }>
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
}

/**
 * Thrown by `rewriteSkill` when the resolved target would back a locked
 * rule's own grade-dimension check. A hard refusal, never a silent skip —
 * see the AC #10 note on `dispatchTriggerActions` for why this is allowed to
 * propagate out of this function instead of being swallowed here.
 */
export class LockedRewriteTargetError extends Error {
  constructor(targetPath: string, dimension: string) {
    super(
      `Refusing to propose a rewrite of "${targetPath}": dimension "${dimension}" is governed by a ` +
        `'locked' rule, which can never be edited automatically (same tier that `+
        `runner.ts's resolveGate refuses to ever let a developer bypass).`
    )
    this.name = 'LockedRewriteTargetError'
  }
}

/**
 * M5-10: reuses the exact `tier === 'locked'` check `runner.ts`'s
 * `resolveGate` already enforces for rule-override bypasses (see that
 * function's own comment — "a pending 'rule-override' gate can only resolve
 * with 'approve' when its rule's tier isn't 'locked'"), applied here to
 * decide whether *this* dimension's skill file is safe to even propose a
 * rewrite for. A 'locked' rule whose condition grades this same dimension is
 * the thing a silent skill rewrite could otherwise undermine — editing the
 * instructions behind a check the developer deliberately made unbypassable,
 * without ever touching the rule itself.
 */
function isDimensionGovernedByLockedRule(config: ShopfloorConfig, dimension: string): boolean {
  for (const pipeline of Object.values(config.pipelines)) {
    for (const node of pipeline.nodes ?? []) {
      for (const rule of node.rules) {
        if (rule.tier === 'locked' && rule.condition?.source === 'grade' && rule.condition.dimension === dimension) {
          return true
        }
      }
    }
  }
  return false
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

  const targetPath = join(ctx.projectPath, '.claude', 'skills', slugify(grade.dimension), 'SKILL.md')

  // Hard-refuse — throw, don't silently skip — if the target backs a locked
  // rule. Never queue the proposal anyway. Also recorded as a visible
  // notification: `maybeRunAutomaticGrading`'s caller treats this whole
  // dispatch as non-fatal to the run and swallows the thrown error, so the
  // notification is what actually makes the refusal visible to the
  // developer, not just an exception nobody sees.
  if (isDimensionGovernedByLockedRule(ctx.config, grade.dimension)) {
    const error = new LockedRewriteTargetError(targetPath, grade.dimension)
    createNotification(ctx, grade, error.message)
    throw error
  }

  const proposal = createRewriteSkillProposal(ctx.db, {
    projectId: ctx.projectId,
    dimension: grade.dimension,
    targetPath,
    newContent: content,
    rationale: grade.rationale
  })

  // Same IPC-push pattern `notifyUser` below already uses: a new pending
  // item the developer needs to act on, surfaced live if the window's open.
  sendToWindow(ctx.win, IPC_CHANNELS.REWRITE_SKILL_PROPOSAL_CREATED, proposal)
}

async function retryTask(ctx: TriggerActionContext): Promise<void> {
  await ctx.resubmitRun(ctx.taskId, 'default')
}

function createNotification(ctx: TriggerActionContext, grade: DimensionGrade, suggestedAction: string): void {
  const id = crypto.randomUUID()
  const now = Date.now()
  ctx.db
    .prepare(
      `INSERT INTO notifications (id, project_id, run_id, dimension, grade, suggested_action, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, ctx.projectId, ctx.runId, grade.dimension, grade.grade, suggestedAction, now)

  sendToWindow(ctx.win, IPC_CHANNELS.IMPROVEMENT_NOTIFICATION_CREATED, {
    id,
    runId: ctx.runId,
    dimension: grade.dimension,
    grade: grade.grade,
    suggestedAction,
    createdAt: now
  })
}

function notifyUser(ctx: TriggerActionContext, grade: DimensionGrade): void {
  const suggestedAction = `Dimension "${grade.dimension}" graded ${grade.grade}: ${grade.rationale}`
  createNotification(ctx, grade, suggestedAction)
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
