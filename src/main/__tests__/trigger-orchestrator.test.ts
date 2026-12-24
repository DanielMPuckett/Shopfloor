import { describe, it, expect, vi, beforeEach } from 'vitest'
import { sep } from 'path'
import { getDatabase } from '../db/database'
import type { ImprovementDimension } from '../../shared/pipeline-types'
import type { DimensionGrade } from '../../shared/ipc-types'

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => ':memory:') }
}))

vi.mock('fs', () => ({
  mkdirSync: vi.fn(),
  writeFileSync: vi.fn()
}))

vi.mock('../providers/registry', () => ({
  providerRegistry: {
    get: vi.fn()
  }
}))

import { mkdirSync, writeFileSync } from 'fs'
import { providerRegistry } from '../providers/registry'
import {
  isTriggerConditionMet,
  isBackoffSatisfied,
  shouldAutoTrigger,
  getImprovementState,
  recordRunCompleted,
  recordAutoGrade,
  dispatchTriggerActions,
  type ImprovementState,
  type TriggerActionContext
} from '../game/trigger-orchestrator'

const mockMkdirSync = vi.mocked(mkdirSync)
const mockWriteFileSync = vi.mocked(writeFileSync)
const mockGetProvider = vi.mocked(providerRegistry.get)

function makeProvider(response: string) {
  return {
    name: 'mock',
    execute: async function* () {
      yield { type: 'token' as const, content: response, timestamp: Date.now() }
    }
  } as unknown as ReturnType<typeof providerRegistry.get>
}

describe('trigger condition evaluation', () => {
  const NOW = 1_700_000_000_000

  it('fires when after_every is true', () => {
    const state: ImprovementState = { runsSinceGrade: 0, lastAutoGradeAt: null }
    expect(isTriggerConditionMet({ after_every: true }, state, NOW)).toBe(true)
  })

  it('does not fire when no trigger condition is configured', () => {
    const state: ImprovementState = { runsSinceGrade: 0, lastAutoGradeAt: null }
    expect(isTriggerConditionMet({}, state, NOW)).toBe(false)
  })

  it('fires every_n once the run count reaches the threshold', () => {
    const below: ImprovementState = { runsSinceGrade: 2, lastAutoGradeAt: null }
    const atThreshold: ImprovementState = { runsSinceGrade: 3, lastAutoGradeAt: null }
    expect(isTriggerConditionMet({ every_n: 3 }, below, NOW)).toBe(false)
    expect(isTriggerConditionMet({ every_n: 3 }, atThreshold, NOW)).toBe(true)
  })

  it('fires schedule immediately when never graded before', () => {
    const state: ImprovementState = { runsSinceGrade: 0, lastAutoGradeAt: null }
    expect(isTriggerConditionMet({ schedule: '0 0 * * *' }, state, NOW)).toBe(true)
  })

  it('fires schedule only once the next cron occurrence has passed', () => {
    const lastAutoGradeAt = new Date('2026-01-01T00:00:01Z').getTime()
    const state: ImprovementState = { runsSinceGrade: 0, lastAutoGradeAt }
    const beforeNextMidnight = new Date('2026-01-01T12:00:00Z').getTime()
    const afterNextMidnight = new Date('2026-01-02T00:00:01Z').getTime()
    expect(isTriggerConditionMet({ schedule: '0 0 * * *' }, state, beforeNextMidnight)).toBe(false)
    expect(isTriggerConditionMet({ schedule: '0 0 * * *' }, state, afterNextMidnight)).toBe(true)
  })

  it('treats an invalid cron expression as never due', () => {
    const state: ImprovementState = { runsSinceGrade: 0, lastAutoGradeAt: NOW - 1000 }
    expect(isTriggerConditionMet({ schedule: 'not a cron expression' }, state, NOW)).toBe(false)
  })

  it('backoff is satisfied when there is no prior automatic grade', () => {
    expect(isBackoffSatisfied({ backoff: { min_interval_minutes: 60 } }, null, NOW)).toBe(true)
  })

  it('backoff holds automatic triggers within the interval', () => {
    const lastAutoGradeAt = NOW - 30 * 60 * 1000 // 30 minutes ago
    expect(isBackoffSatisfied({ backoff: { min_interval_minutes: 60 } }, lastAutoGradeAt, NOW)).toBe(false)
  })

  it('backoff releases once the interval has elapsed', () => {
    const lastAutoGradeAt = NOW - 90 * 60 * 1000 // 90 minutes ago
    expect(isBackoffSatisfied({ backoff: { min_interval_minutes: 60 } }, lastAutoGradeAt, NOW)).toBe(true)
  })

  it('shouldAutoTrigger combines condition and backoff', () => {
    const recentlyGraded: ImprovementState = { runsSinceGrade: 0, lastAutoGradeAt: NOW - 1000 }
    expect(
      shouldAutoTrigger({ after_every: true, backoff: { min_interval_minutes: 60 } }, recentlyGraded, NOW)
    ).toBe(false)
    expect(shouldAutoTrigger({ after_every: true }, recentlyGraded, NOW)).toBe(true)
  })
})

describe('improvement_state bookkeeping', () => {
  function makeDb() {
    return getDatabase(':memory:')
  }

  it('defaults to zero runs and no prior grade for an unseen project', () => {
    const db = makeDb()
    expect(getImprovementState(db, 'proj-1')).toEqual({ runsSinceGrade: 0, lastAutoGradeAt: null })
    db.close()
  })

  it('increments runs_since_grade on each completed run', () => {
    const db = makeDb()
    recordRunCompleted(db, 'proj-1')
    const state = recordRunCompleted(db, 'proj-1')
    expect(state.runsSinceGrade).toBe(2)
    db.close()
  })

  it('resets the counter and records the timestamp on an automatic grade', () => {
    const db = makeDb()
    recordRunCompleted(db, 'proj-1')
    recordRunCompleted(db, 'proj-1')
    recordAutoGrade(db, 'proj-1', 12345)
    expect(getImprovementState(db, 'proj-1')).toEqual({ runsSinceGrade: 0, lastAutoGradeAt: 12345 })
    db.close()
  })
})

describe('dispatchTriggerActions', () => {
  function makeCtx(overrides: Partial<TriggerActionContext> = {}): TriggerActionContext {
    const db = getDatabase(':memory:')
    db.prepare(
      "INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('proj-1', 'p', '/fake/project', 0, 0)"
    ).run()
    db.prepare(
      "INSERT INTO tasks (id, project_id, title, status, created_at, updated_at) VALUES ('task-1', 'proj-1', 't', 'pending', 0, 0)"
    ).run()
    db.prepare("INSERT INTO runs (id, task_id, status) VALUES ('run-1', 'task-1', 'success')").run()
    return {
      db,
      win: { webContents: { send: vi.fn() } },
      projectId: 'proj-1',
      projectPath: '/fake/project',
      runId: 'run-1',
      taskId: 'task-1',
      model: 'llama3',
      resubmitRun: vi.fn().mockResolvedValue({ runId: 'run-2' }),
      ...overrides
    }
  }

  const dimensions: ImprovementDimension[] = [
    { name: 'spec_adherence', trigger_rewrite_below: 'C', on_trigger: ['rewrite_skill', 'retry_task', 'notify_user'] }
  ]
  const grades: DimensionGrade[] = [{ dimension: 'spec_adherence', grade: 'D', rationale: 'missed AC' }]

  beforeEach(() => {
    mockMkdirSync.mockReset()
    mockWriteFileSync.mockReset()
    mockGetProvider.mockReset()
  })

  it('does not dispatch any action when the grade meets the threshold', async () => {
    const ctx = makeCtx()
    const passingGrades: DimensionGrade[] = [{ dimension: 'spec_adherence', grade: 'B', rationale: 'fine' }]
    await dispatchTriggerActions(ctx, dimensions, passingGrades)
    expect(mockWriteFileSync).not.toHaveBeenCalled()
    expect(ctx.resubmitRun).not.toHaveBeenCalled()
    expect(ctx.win.webContents.send).not.toHaveBeenCalled()
    ctx.db.close()
  })

  it('rewrite_skill writes the skill file to disk under .claude/skills', async () => {
    mockGetProvider.mockReturnValue(makeProvider('# Rewritten skill\n\nBe more precise.'))
    const ctx = makeCtx({ resubmitRun: vi.fn().mockResolvedValue({ runId: 'run-2' }) })
    await dispatchTriggerActions(ctx, dimensions, grades)

    expect(mockMkdirSync).toHaveBeenCalledWith(
      expect.stringContaining(`${sep}.claude${sep}skills`),
      { recursive: true }
    )
    expect(mockWriteFileSync).toHaveBeenCalledWith(
      expect.stringContaining('SKILL.md'),
      '# Rewritten skill\n\nBe more precise.',
      'utf8'
    )
    ctx.db.close()
  })

  it('retry_task re-queues the original task', async () => {
    mockGetProvider.mockReturnValue(makeProvider('skill content'))
    const resubmitRun = vi.fn().mockResolvedValue({ runId: 'run-2' })
    const ctx = makeCtx({ resubmitRun })
    await dispatchTriggerActions(ctx, dimensions, grades)

    expect(resubmitRun).toHaveBeenCalledWith('task-1', 'default')
    ctx.db.close()
  })

  it('notify_user writes a notification record and sends an IPC event, with no other side effect', async () => {
    const onlyNotify: ImprovementDimension[] = [
      { name: 'spec_adherence', trigger_rewrite_below: 'C', on_trigger: ['notify_user'] }
    ]
    const ctx = makeCtx()
    await dispatchTriggerActions(ctx, onlyNotify, grades)

    const row = ctx.db.prepare('SELECT * FROM notifications WHERE run_id = ?').get('run-1') as
      | { dimension: string; grade: string }
      | undefined
    expect(row).toBeDefined()
    expect(row?.dimension).toBe('spec_adherence')
    expect(row?.grade).toBe('D')
    expect(ctx.win.webContents.send).toHaveBeenCalledOnce()
    expect(mockWriteFileSync).not.toHaveBeenCalled()
    expect(ctx.resubmitRun).not.toHaveBeenCalled()
    ctx.db.close()
  })

  it('records the trigger_action on the grade_results row for each fired action', async () => {
    const onlyNotify: ImprovementDimension[] = [
      { name: 'spec_adherence', trigger_rewrite_below: 'C', on_trigger: ['notify_user'] }
    ]
    const ctx = makeCtx()
    ctx.db
      .prepare(
        "INSERT INTO grade_results (id, run_id, dimension, grade, rationale, created_at) VALUES ('gr-1', 'run-1', 'spec_adherence', 'D', 'missed AC', 0)"
      )
      .run()
    await dispatchTriggerActions(ctx, onlyNotify, grades)

    const row = ctx.db.prepare('SELECT trigger_action FROM grade_results WHERE id = ?').get('gr-1') as {
      trigger_action: string | null
    }
    expect(row.trigger_action).toBe('notify_user')
    ctx.db.close()
  })
})
