import { describe, it, expect, vi, beforeEach } from 'vitest'
import { sep } from 'path'
import { getDatabase } from '../db/database'
import type { ImprovementDimension, ShopfloorConfig, Rule } from '../../shared/pipeline-types'
import type { DimensionGrade } from '../../shared/ipc-types'

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => ':memory:') }
}))

vi.mock('fs', () => ({
  mkdirSync: vi.fn(),
  writeFileSync: vi.fn(),
  readFileSync: vi.fn(),
  existsSync: vi.fn(() => false)
}))

vi.mock('../providers/registry', () => ({
  providerRegistry: {
    get: vi.fn()
  }
}))

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { providerRegistry } from '../providers/registry'
import {
  isTriggerConditionMet,
  isBackoffSatisfied,
  shouldAutoTrigger,
  getImprovementState,
  recordRunCompleted,
  recordAutoGrade,
  dispatchTriggerActions,
  LockedRewriteTargetError,
  type ImprovementState,
  type TriggerActionContext
} from '../game/trigger-orchestrator'

const mockMkdirSync = vi.mocked(mkdirSync)
const mockWriteFileSync = vi.mocked(writeFileSync)
const mockGetProvider = vi.mocked(providerRegistry.get)

// A minimal-but-real-shaped ShopfloorConfig — only the fields
// `isDimensionGovernedByLockedRule`/`maybeRunAutomaticGrading` actually read
// (`pipelines[*].nodes[*].rules`) are populated with real values; the rest
// are present only to satisfy the type.
function makeConfig(rules: Rule[] = []): ShopfloorConfig {
  return {
    version: 1,
    project: { name: 'p', max_worktrees: 1, output: { mode: 'local' } },
    pipelines: {
      default: {
        steps: [],
        nodes: [
          {
            id: 'n1',
            name: 'n1',
            step: { type: 'run-shell', name: 'n1', command: 'true' },
            inputPorts: [],
            outputPorts: [],
            rules
          }
        ],
        edges: []
      }
    },
    environment: { ports: [] },
    improvement_loop: { dimensions: [], triggers: {} }
  }
}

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
      config: makeConfig(),
      tryAgain: vi.fn(async () => undefined),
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
    expect(ctx.tryAgain).not.toHaveBeenCalled()
    expect(ctx.win.webContents.send).not.toHaveBeenCalled()
    ctx.db.close()
  })

  it('rewrite_skill creates a pending proposal instead of writing the skill file directly (M5-10)', async () => {
    mockGetProvider.mockReturnValue(makeProvider('# Rewritten skill\n\nBe more precise.'))
    const ctx = makeCtx()
    await dispatchTriggerActions(ctx, dimensions, grades)

    // No direct file write — that only happens once a proposal is approved.
    expect(mockMkdirSync).not.toHaveBeenCalled()
    expect(mockWriteFileSync).not.toHaveBeenCalled()

    const row = ctx.db
      .prepare('SELECT * FROM rewrite_skill_proposals WHERE project_id = ?')
      .get('proj-1') as
      | { dimension: string; target_path: string; new_content: string; rationale: string; status: string }
      | undefined
    expect(row).toBeDefined()
    expect(row?.dimension).toBe('spec_adherence')
    expect(row?.target_path).toContain(`${sep}.claude${sep}skills`)
    expect(row?.target_path).toContain('SKILL.md')
    expect(row?.new_content).toBe('# Rewritten skill\n\nBe more precise.')
    expect(row?.rationale).toBe('missed AC')
    expect(row?.status).toBe('pending')

    // The pending proposal is pushed to the renderer the same way
    // IMPROVEMENT_NOTIFICATION_CREATED already does.
    expect(ctx.win.webContents.send).toHaveBeenCalledWith(
      'rewrite-skill-proposals:created',
      expect.objectContaining({ dimension: 'spec_adherence', status: 'pending' })
    )
    ctx.db.close()
  })

  it('rewrite_skill hard-refuses (throws) when the dimension is governed by a locked rule, and never creates a proposal', async () => {
    mockGetProvider.mockReturnValue(makeProvider('# Rewritten skill\n\nBe more precise.'))
    const lockedRule: Rule = {
      id: 'locked-1',
      kind: 'fallback',
      tier: 'locked',
      governanceScope: 'both',
      condition: { source: 'grade', dimension: 'spec_adherence', threshold: 'C' },
      fallbackEdgeId: 'e1'
    }
    const ctx = makeCtx({ config: makeConfig([lockedRule]) })

    await expect(dispatchTriggerActions(ctx, dimensions, grades)).rejects.toThrow(LockedRewriteTargetError)

    expect(mockMkdirSync).not.toHaveBeenCalled()
    expect(mockWriteFileSync).not.toHaveBeenCalled()

    const row = ctx.db.prepare('SELECT * FROM rewrite_skill_proposals WHERE project_id = ?').get('proj-1')
    expect(row).toBeUndefined()

    // Made visible via the existing notifications channel, not just an
    // exception nobody sees — maybeRunAutomaticGrading's caller swallows the
    // throw as non-fatal to the run, so this is what the developer actually
    // sees.
    const notification = ctx.db
      .prepare('SELECT * FROM notifications WHERE run_id = ?')
      .get('run-1') as { suggested_action: string } | undefined
    expect(notification?.suggested_action).toContain('locked')

    ctx.db.close()
  })

  it('retry_task waits for the better skill when one is written', async () => {
    mockGetProvider.mockReturnValue(makeProvider('skill content'))
    const ctx = makeCtx()
    await dispatchTriggerActions(ctx, dimensions, grades)

    expect(ctx.tryAgain).not.toHaveBeenCalled()
    expect(ctx.db.prepare('SELECT run_id, retry FROM rewrite_skill_proposals').get()).toEqual({ run_id: 'run-1', retry: 1 })
    ctx.db.close()
  })

  it('retry_task alone starts one second try, and never a third', async () => {
    const two: ImprovementDimension[] = ['spec_adherence', 'tests'].map((name) => ({ name, trigger_rewrite_below: 'C', on_trigger: ['retry_task'] }))
    const low: DimensionGrade[] = two.map(({ name }) => ({ dimension: name, grade: 'D', rationale: '' }))
    const first = makeCtx()
    await dispatchTriggerActions(first, two, low)
    expect(first.tryAgain).toHaveBeenCalledOnce()
    first.db.close()

    const second = makeCtx({ isSecondTry: true })
    await dispatchTriggerActions(second, two, low)
    expect(second.tryAgain).not.toHaveBeenCalled()
    expect(second.db.prepare('SELECT suggested_action FROM notifications').pluck().get()).toContain('second try was graded D')
    second.db.close()
  })

  it('rewrite_skill gives the skill of now to the model, and says so when nothing comes back', async () => {
    vi.mocked(existsSync).mockReturnValue(true)
    vi.mocked(readFileSync).mockReturnValue('Always add a test.')
    const execute = vi.fn(async function* (_step: { system_prompt?: string }) {})
    mockGetProvider.mockReturnValue({ name: 'mock', execute })
    const ctx = makeCtx()
    await dispatchTriggerActions(ctx, dimensions, grades)
    expect(execute.mock.calls[0][0].system_prompt).toContain('Always add a test.')
    expect(ctx.db.prepare('SELECT 1 FROM rewrite_skill_proposals').get()).toBeUndefined()
    expect(ctx.db.prepare('SELECT suggested_action FROM notifications').pluck().get()).toBe('No better skill could be written for "spec_adherence".')
    vi.mocked(existsSync).mockReturnValue(false)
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
    expect(ctx.tryAgain).not.toHaveBeenCalled()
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
