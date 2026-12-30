import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdtempSync, rmSync, readFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { getDatabase } from '../db/database'
import type Database from 'better-sqlite3'
import type { AgentMessage } from '../../shared/ipc-types'

// ---------------------------------------------------------------------------
// Unlike pipeline.test.ts, this file exercises the `custom` step branch
// against a REAL temp worktree directory and a REAL spawned node process
// (cross-platform via `node -e`), to genuinely prove input-env injection,
// output-file capture, and timeout enforcement — not just that the mocked
// spawn was called with the right arguments.
// ---------------------------------------------------------------------------

const { mockCleanup } = vi.hoisted(() => ({
  mockCleanup: vi.fn().mockResolvedValue(undefined)
}))

let worktreePath: string

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => ':memory:') }
}))

vi.mock('../worktree/manager', () => ({
  createWorktree: vi.fn(async () => ({
    session: { id: 'ws1', path: worktreePath },
    path: worktreePath,
    branch: 'shopfloor/run-abc',
    cleanup: mockCleanup
  }))
}))

vi.mock('../output/branch-output', () => ({
  hasChanges: vi.fn(async () => true),
  saveUnfinishedWork: vi.fn(async () => false),
  writeBranchOutput: vi.fn().mockResolvedValue({
    mode: 'local',
    branchName: 'shopfloor/run-abc',
    branchUrl: null,
    prUrl: null
  })
}))

function seedProject(db: Database.Database, projectId: string): void {
  const now = Date.now()
  db.prepare(
    'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(projectId, 'test-project', '/tmp/test-project', now, now)
}

function seedTask(db: Database.Database, taskId: string, projectId: string): void {
  const now = Date.now()
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
     VALUES (?, ?, 'task', '', 'pending', ?, ?)`
  ).run(taskId, projectId, now, now)
}

function seedRun(db: Database.Database, runId: string, taskId: string): void {
  db.prepare("INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'pending')").run(runId, taskId)
}

function makeMockWin() {
  return { webContents: { send: vi.fn() } }
}

import type { ShopfloorConfig } from '../../shared/pipeline-types'

function makeConfig(steps: unknown[] = []): ShopfloorConfig {
  return {
    version: 1 as const,
    project: { name: 'test', max_worktrees: 2, output: { mode: 'local' as const } },
    pipelines: { default: { steps: steps as ShopfloorConfig['pipelines']['default']['steps'] } },
    environment: { ports: [] },
    improvement_loop: { dimensions: [], triggers: { manual: true } }
  }
}

import { executePipeline } from '../pipeline/runner'

describe('executePipeline — custom step (real process)', () => {
  let db: Database.Database
  let projectId: string
  let taskId: string
  let runId: string
  let win: ReturnType<typeof makeMockWin>

  beforeEach(() => {
    projectId = crypto.randomUUID()
    taskId = crypto.randomUUID()
    runId = crypto.randomUUID()
    worktreePath = mkdtempSync(join(tmpdir(), 'shopfloor-custom-step-'))
    db = getDatabase(':memory:')
    seedProject(db, projectId)
    seedTask(db, taskId, projectId)
    seedRun(db, runId, taskId)
    win = makeMockWin()
    mockCleanup.mockReset().mockResolvedValue(undefined)
  })

  afterEach(() => {
    db.close()
    rmSync(worktreePath, { recursive: true, force: true, maxRetries: 5 })
  })

  it('injects declared inputs as environment variables', async () => {
    process.env.MY_INPUT = 'secret-value'
    try {
      const config = makeConfig([
        {
          type: 'custom',
          name: 'echo-input',
          exec: `node -e "require('fs').writeFileSync('${join(worktreePath, 'input-seen.txt').replace(/\\/g, '\\\\')}', process.env.MY_INPUT || '')"`,
          inputs: ['MY_INPUT']
        }
      ])

      await executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
      })

      const seen = readFileSync(join(worktreePath, 'input-seen.txt'), 'utf8')
      expect(seen).toBe('secret-value')
    } finally {
      delete process.env.MY_INPUT
    }
  })

  it('captures declared outputs for later steps via getStepOutput', async () => {
    const { getStepOutput } = await import('../pipeline/runner')

    const config = makeConfig([
      {
        type: 'custom',
        name: 'produce-output',
        exec: `node -e "require('fs').writeFileSync(process.env.SHOPFLOOR_OUTPUTS_PATH, JSON.stringify({report: 'ok'}))"`,
        outputs: ['report']
      }
    ])

    await executePipeline({
      db, globalDb: db, win: win as never, projectId,
      projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
    })

    expect(getStepOutput(runId, 'produce-output')).toEqual({ report: 'ok' })

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it.each([false, true])('stops a step whose tool server does not start, and goes on only when told to (%s)', async (goOn) => {
    const config = {
      ...makeConfig([
        { type: 'invoke-model', name: 'think', model: 'ollama/any', mcp_servers: ['gone'], continue_on_error: goOn },
        { type: 'custom', name: 'after', exec: `node -e "require('fs').writeFileSync('after.txt', '')"` }
      ]),
      mcp_servers: { gone: { command: 'no-such-program-here' } }
    }
    await executePipeline({
      db, globalDb: db, win: win as never, projectId,
      projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
    })
    expect(existsSync(join(worktreePath, 'after.txt'))).toBe(goOn)
    expect(JSON.stringify(win.webContents.send.mock.calls)).toContain('did not start (no-such-program-here)')
  })

  it('enforces timeout by killing the process and failing the step', async () => {
    const config = makeConfig([
      {
        type: 'custom',
        name: 'slow-step',
        exec: `node -e "setTimeout(() => {}, 10000)"`,
        timeout: 1
      }
    ])

    await executePipeline({
      db, globalDb: db, win: win as never, projectId,
      projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
    })

    const row = db.prepare('SELECT status, error FROM runs WHERE id = ?').get(runId) as {
      status: string
      error: string | null
    }
    expect(row.status).toBe('failed')
    expect(row.error).toContain('timed out')
  }, 10000)

  it('respects continue_on_error on non-zero exit', async () => {
    const config = makeConfig([
      { type: 'custom', name: 'failing', exec: `node -e "process.exit(1)"`, continue_on_error: true }
    ])

    await executePipeline({
      db, globalDb: db, win: win as never, projectId,
      projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
    })

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('surfaces stdout through the Mission HUD transcript like run-shell', async () => {
    const config = makeConfig([
      { type: 'custom', name: 'logs', exec: `node -e "console.log('hello from custom')"` }
    ])

    await executePipeline({
      db, globalDb: db, win: win as never, projectId,
      projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
    })

    const rows = db
      .prepare(`SELECT * FROM agent_messages WHERE run_id = ? AND type = 'shell-stdout'`)
      .all(runId) as AgentMessage[]
    expect(rows.some((r) => r.content === 'hello from custom')).toBe(true)
  })
})
