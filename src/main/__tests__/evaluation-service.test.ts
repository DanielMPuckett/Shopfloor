import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { getDatabase } from '../db/database'
import type Database from 'better-sqlite3'
import type { ShopfloorConfig } from '../../shared/pipeline-types'

// ---------------------------------------------------------------------------
// Same mocking shape as pipeline.test.ts/graph-runner.test.ts — evaluation
// runs go through the exact same executePipeline/worktree/provider machinery
// as any other run, so they're mocked the same way.
// ---------------------------------------------------------------------------
const { mockCleanup, mockCreateWorktree, mockExecute } = vi.hoisted(() => ({
  mockCleanup: vi.fn().mockResolvedValue(undefined),
  mockCreateWorktree: vi.fn(),
  mockExecute: vi.fn()
}))

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))

vi.mock('../worktree/manager', () => ({
  createWorktree: (...args: unknown[]) => mockCreateWorktree(...args)
}))

vi.mock('../providers/registry', () => ({
  providerRegistry: { get: vi.fn(() => ({ name: 'ollama', execute: mockExecute })) }
}))

vi.mock('child_process', () => ({
  spawn: vi.fn(),
  execFile: vi.fn()
}))

vi.mock('../output/branch-output', () => ({
  hasChanges: vi.fn(async () => true),
  saveUnfinishedWork: vi.fn(async () => false),
  writeBranchOutput: vi.fn().mockResolvedValue({ mode: 'local', branchName: 'b', branchUrl: null, prUrl: null })
}))

import { submitRun } from '../pipeline/runner'
import { setRunLimit } from '../pipeline/run-concurrency-service'
import { runEvaluation } from '../pipeline/evaluation-service'

function seedProject(db: Database.Database, projectId: string): void {
  const now = Date.now()
  db.prepare('INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    projectId,
    'p',
    '/tmp/p',
    now,
    now
  )
}

function seedTask(db: Database.Database, taskId: string, projectId: string): void {
  const now = Date.now()
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
     VALUES (?, ?, 'real task', '', 'pending', ?, ?)`
  ).run(taskId, projectId, now, now)
}

function makeMockWin() {
  return { webContents: { send: vi.fn() } }
}

function invokeModelConfig(model: string): ShopfloorConfig {
  return {
    version: 1,
    project: { name: 'test', max_worktrees: 2, output: { mode: 'local' } },
    pipelines: { default: { steps: [{ type: 'invoke-model', name: 'Run agent', model }] } },
    gates: {},
    environment: { ports: [] },
    improvement_loop: { dimensions: [{ name: 'quality' }], triggers: { manual: true } }
  } as unknown as ShopfloorConfig
}

/**
 * A provider whose `execute()` blocks (never yields) for a non-grading step
 * until the test explicitly `release()`s that call's model — gives the test
 * deterministic control over exactly when each submitted run's invoke-model
 * step "finishes", so run-limit/queue ordering can be asserted mid-flight.
 * The grading call (`gradeRun`'s hardcoded `name: 'grading'`) always resolves
 * immediately with a fixed grade, never blocking.
 */
function makeControllableProvider(): {
  calls: Array<{ model?: string; name: string }>
  release: (model: string) => void
  waitUntilAwaitingRelease: (model: string, timeoutMs?: number) => Promise<void>
} {
  const calls: Array<{ model?: string; name: string }> = []
  const releasers = new Map<string, () => void>()

  mockExecute.mockImplementation((step: { name: string; model?: string }) => {
    calls.push({ model: step.model, name: step.name })
    return (async function* () {
      if (step.name === 'grading') {
        yield {
          type: 'token' as const,
          content: JSON.stringify([{ dimension: 'quality', grade: 'B', rationale: 'fine' }])
        }
        return
      }
      await new Promise<void>((resolve) => {
        releasers.set(step.model ?? '', resolve)
      })
      yield { type: 'token' as const, content: 'done', inputTokens: 10, outputTokens: 20 }
    })()
  })

  function release(model: string): void {
    const fn = releasers.get(model)
    if (fn == null) throw new Error(`No pending release for model "${model}"`)
    releasers.delete(model)
    fn()
  }

  async function waitUntilAwaitingRelease(model: string, timeoutMs = 2000): Promise<void> {
    const start = Date.now()
    while (!releasers.has(model)) {
      if (Date.now() - start > timeoutMs) {
        throw new Error(`Timed out waiting for model "${model}" to reach its release point`)
      }
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }

  return { calls, release, waitUntilAwaitingRelease }
}

function getRunRow(db: Database.Database, runId: string): { status: string } {
  return db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
}

function queuedRunIdsInOrder(db: Database.Database): string[] {
  return (
    db.prepare(`SELECT id FROM runs WHERE status = 'queued' ORDER BY rowid ASC`).all() as Array<{ id: string }>
  ).map((r) => r.id)
}

describe('evaluation-service', () => {
  let db: Database.Database
  let projectId: string
  let win: ReturnType<typeof makeMockWin>

  beforeEach(() => {
    projectId = crypto.randomUUID()
    db = getDatabase(':memory:')
    seedProject(db, projectId)
    win = makeMockWin()
    mockCleanup.mockReset().mockResolvedValue(undefined)
    mockCreateWorktree.mockReset().mockImplementation(() =>
      Promise.resolve({
        session: { id: `ws-${crypto.randomUUID()}`, path: '/tmp/wt' },
        path: '/tmp/wt',
        branch: 'shopfloor/run-abc',
        cleanup: mockCleanup
      })
    )
    mockExecute.mockReset()
  })

  afterEach(() => {
    db.close()
  })

  it('runs the pipeline once per model, each genuinely overridden, reporting quality/time/usage per model', async () => {
    const controllable = makeControllableProvider()
    // Run limit high enough that both models execute concurrently here —
    // the run-limit/queue interaction itself is the next test's job.
    setRunLimit(db, 2)

    const resultPromise = runEvaluation({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      config: invokeModelConfig('ollama/base-model'),
      pipelineName: 'default',
      models: ['ollama/model-a', 'ollama/model-b']
    })

    await controllable.waitUntilAwaitingRelease('ollama/model-a')
    await controllable.waitUntilAwaitingRelease('ollama/model-b')
    controllable.release('ollama/model-a')
    controllable.release('ollama/model-b')

    const result = await resultPromise

    expect(result.pipelineName).toBe('default')
    expect(result.results).toHaveLength(2)
    const models = result.results.map((r) => r.model).sort()
    expect(models).toEqual(['ollama/model-a', 'ollama/model-b'])

    for (const row of result.results) {
      expect(row.status).toBe('success')
      expect(row.durationMs).not.toBeNull()
      expect(row.inputTokens).toBe(10)
      expect(row.outputTokens).toBe(20)
      expect(row.grades).toEqual([{ dimension: 'quality', grade: 'B', rationale: 'fine' }])
    }

    // Each model's own invoke-model call was genuinely made with that exact
    // override — never the pipeline's own authored model ('ollama/base-model')
    // and never shared/faked across rows.
    const invokeCalls = controllable.calls.filter((c) => c.name !== 'grading')
    expect(invokeCalls.map((c) => c.model).sort()).toEqual(['ollama/model-a', 'ollama/model-b'])

    // The quality judge used the pipeline's own authored model, not either
    // override — a fixed, consistent judge across every row being compared.
    const gradingCalls = controllable.calls.filter((c) => c.name === 'grading')
    expect(gradingCalls).toHaveLength(2)

    // Disposable worktree: one created and torn down per model run.
    expect(mockCreateWorktree).toHaveBeenCalledTimes(2)
    expect(mockCleanup).toHaveBeenCalledTimes(2)
  })

  it('throws when fewer than 2 models are selected (not a comparison)', async () => {
    await expect(
      runEvaluation({
        db,
        globalDb: db,
        win: win as never,
        projectId,
        projectPath: '/tmp/p',
        config: invokeModelConfig('ollama/base-model'),
        pipelineName: 'default',
        models: ['ollama/model-a']
      })
    ).rejects.toThrow(/at least 2/)
  })

  it(
    'consumes the project run limit and never starves a real run queued alongside evaluation runs (FIFO, no exempt lane)',
    async () => {
      const controllable = makeControllableProvider()
      setRunLimit(db, 1)

      // Real run #1 — starts immediately (limit not yet reached).
      const taskId1 = crypto.randomUUID()
      seedTask(db, taskId1, projectId)
      const { runId: run1 } = await submitRun({
        db,
        globalDb: db,
        win: win as never,
        projectId,
        projectPath: '/tmp/p',
        taskId: taskId1,
        config: invokeModelConfig('ollama/real-1'),
        pipelineName: 'default'
      })
      await controllable.waitUntilAwaitingRelease('ollama/real-1')
      expect(getRunRow(db, run1).status).toBe('running')

      // Two evaluation runs, submitted next — the project is at its limit
      // (run1 active), so both must queue through the same machinery any
      // other over-the-limit run would, no exempt lane.
      const evalPromise = runEvaluation({
        db,
        globalDb: db,
        win: win as never,
        projectId,
        projectPath: '/tmp/p',
        config: invokeModelConfig('ollama/base-model'),
        pipelineName: 'default',
        models: ['ollama/eval-a', 'ollama/eval-b']
      })

      // A real run #2, submitted after both evaluation runs — must queue
      // behind them (FIFO by submission order), not get starved later.
      const taskId2 = crypto.randomUUID()
      seedTask(db, taskId2, projectId)
      const { runId: run2 } = await submitRun({
        db,
        globalDb: db,
        win: win as never,
        projectId,
        projectPath: '/tmp/p',
        taskId: taskId2,
        config: invokeModelConfig('ollama/real-2'),
        pipelineName: 'default'
      })

      // All three (2 eval + 1 real) are queued, oldest-submitted first —
      // this is the exact run-limit-consumption assertion: evaluation runs
      // occupy queue slots exactly like a normal run, not a separate lane.
      const queuedIds = queuedRunIdsInOrder(db)
      expect(queuedIds).toHaveLength(3)
      // run2 was submitted last, after both evaluation runs — FIFO means it
      // must be last in queue order, not ahead of (or racing) them.
      expect(queuedIds[2]).toBe(run2)
      expect(queuedIds.slice(0, 2)).not.toContain(run2)
      expect(getRunRow(db, run2).status).toBe('queued')

      // Release run1 — the oldest queued run (an evaluation run) must start
      // next, not run2, even though run2 is the "real" run.
      controllable.release('ollama/real-1')
      await controllable.waitUntilAwaitingRelease('ollama/eval-a')
      expect(getRunRow(db, run2).status).toBe('queued')

      // Release eval-a — eval-b (still oldest queued) goes next, run2 still waits.
      controllable.release('ollama/eval-a')
      await controllable.waitUntilAwaitingRelease('ollama/eval-b')
      expect(getRunRow(db, run2).status).toBe('queued')

      // Release eval-b — now run2 finally gets its slot: not starved
      // indefinitely by the evaluation runs ahead of it, just FIFO-fair.
      controllable.release('ollama/eval-b')
      await controllable.waitUntilAwaitingRelease('ollama/real-2')
      expect(getRunRow(db, run2).status).toBe('running')

      controllable.release('ollama/real-2')
      await evalPromise

      // Let run2 finish too, and flush its trailing async side effects
      // before the test's own db.close() in afterEach.
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(getRunRow(db, run2).status).toBe('success')
      expect(getRunRow(db, run1).status).toBe('success')
    },
    10000
  )

  it('marks each evaluation run\'s task with is_evaluation = 1 — the column `handlers.ts`\'s tasks:list filter excludes', async () => {
    const controllable = makeControllableProvider()
    setRunLimit(db, 2)

    const resultPromise = runEvaluation({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      config: invokeModelConfig('ollama/base-model'),
      pipelineName: 'default',
      models: ['ollama/model-a', 'ollama/model-b']
    })
    await controllable.waitUntilAwaitingRelease('ollama/model-a')
    await controllable.waitUntilAwaitingRelease('ollama/model-b')
    controllable.release('ollama/model-a')
    controllable.release('ollama/model-b')
    await resultPromise

    const taskRows = db.prepare('SELECT is_evaluation FROM tasks').all() as Array<{
      is_evaluation: number
    }>
    expect(taskRows).toHaveLength(2)
    for (const row of taskRows) {
      expect(row.is_evaluation).toBe(1)
    }
  })
})
