import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import { getDatabase } from '../db/database'
import type Database from 'better-sqlite3'
import type { AgentMessage } from '../../shared/ipc-types'
import { IPC_CHANNELS } from '../../shared/ipc-types'

// ---------------------------------------------------------------------------
// Hoist mock handles so they can be referenced inside vi.mock factories
// ---------------------------------------------------------------------------
const { mockCleanup, mockExecute, mockSpawn } = vi.hoisted(() => ({
  mockCleanup: vi.fn().mockResolvedValue(undefined),
  mockExecute: vi.fn(),
  mockSpawn: vi.fn()
}))

// ---------------------------------------------------------------------------
// Mock electron so the module loads without a running Electron process
// ---------------------------------------------------------------------------
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => ':memory:') }
}))

// ---------------------------------------------------------------------------
// Mock worktree/manager
// ---------------------------------------------------------------------------
vi.mock('../worktree/manager', () => ({
  createWorktree: vi.fn().mockResolvedValue({
    session: { id: 'ws1', path: '/tmp/wt' },
    path: '/tmp/wt',
    branch: 'shopfloor/run-abc',
    cleanup: mockCleanup
  })
}))

// ---------------------------------------------------------------------------
// Mock providers/registry
// ---------------------------------------------------------------------------
vi.mock('../providers/registry', () => ({
  providerRegistry: {
    get: vi.fn(() => ({
      name: 'ollama',
      execute: mockExecute
    }))
  }
}))

// ---------------------------------------------------------------------------
// Mock child_process — spawn returns an EventEmitter-based fake child
// (execFile is also re-exported so branch-output.ts can import it)
// ---------------------------------------------------------------------------
vi.mock('child_process', () => ({
  spawn: (...args: unknown[]) => mockSpawn(...args),
  execFile: vi.fn()
}))

// ---------------------------------------------------------------------------
// Mock branch-output so pipeline tests don't perform real git/gh calls
// ---------------------------------------------------------------------------
vi.mock('../output/branch-output', () => ({
  writeBranchOutput: vi.fn().mockResolvedValue({
    mode: 'local',
    branchName: 'shopfloor/run-abc',
    branchUrl: null,
    prUrl: null
  })
}))

// Helper: build a fake ChildProcess with proper Readable streams
function makeFakeChild(exitCode = 0, stdoutLines: string[] = [], stderrLines: string[] = []) {
  const child = new EventEmitter() as EventEmitter & {
    stdout: PassThrough
    stderr: PassThrough
  }
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()

  setImmediate(() => {
    for (const line of stdoutLines) {
      child.stdout.write(line + '\n')
    }
    child.stdout.end()

    for (const line of stderrLines) {
      child.stderr.write(line + '\n')
    }
    child.stderr.end()
  })

  // Emit close after streams have ended
  setImmediate(() => setImmediate(() => child.emit('close', exitCode)))
  return child
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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
  return {
    webContents: { send: vi.fn() }
  }
}

function makeConfig(steps = []) {
  return {
    version: 1 as const,
    project: { name: 'test', max_worktrees: 2, output: { mode: 'local' as const } },
    pipelines: { default: { steps } },
    gates: {},
    environment: { ports: [] },
    improvement_loop: { dimensions: [], triggers: { manual: true } }
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

import { executePipeline } from '../pipeline/runner'

describe('executePipeline', () => {
  let db: Database.Database
  let projectId: string
  let taskId: string
  let runId: string
  let win: ReturnType<typeof makeMockWin>

  beforeEach(() => {
    projectId = crypto.randomUUID()
    taskId = crypto.randomUUID()
    runId = crypto.randomUUID()
    db = getDatabase(':memory:')
    seedProject(db, projectId)
    seedTask(db, taskId, projectId)
    seedRun(db, runId, taskId)
    win = makeMockWin()
    mockCleanup.mockReset().mockResolvedValue(undefined)
    mockSpawn.mockReset()
    mockExecute.mockReset()
  })

  afterEach(() => {
    db.close()
  })

  it('updates run status to running then success', async () => {
    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/test-project',
      taskId,
      runId,
      config: makeConfig(),
      pipelineName: 'default'
    })

    const row = db
      .prepare('SELECT status, started_at, completed_at FROM runs WHERE id = ?')
      .get(runId) as { status: string; started_at: number | null; completed_at: number | null }

    expect(row.status).toBe('success')
    expect(row.started_at).toBeGreaterThan(0)
    expect(row.completed_at).toBeGreaterThan(0)
  })

  it('calls cleanup even when a step throws', async () => {
    // Create a config with an invoke-model step that will fail
    mockExecute.mockImplementation(async function* () {
      throw new Error('provider error')
    })

    const config = makeConfig([
      { type: 'invoke-model', name: 'failing-step', model: 'llama3' }
    ] as never)

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/test-project',
      taskId,
      runId,
      config,
      pipelineName: 'default'
    })

    expect(mockCleanup).toHaveBeenCalledOnce()

    const row = db
      .prepare('SELECT status FROM runs WHERE id = ?')
      .get(runId) as { status: string }
    expect(row.status).toBe('failed')
  })

  it('emits RUN_STEP_STARTED, RUN_STEP_COMPLETED, and RUN_COMPLETED events', async () => {
    // A simple run-shell step
    mockSpawn.mockReturnValue(makeFakeChild(0))

    const config = makeConfig([
      { type: 'run-shell', name: 'build', command: 'echo hello' }
    ] as never)

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/test-project',
      taskId,
      runId,
      config,
      pipelineName: 'default'
    })

    const calls = win.webContents.send.mock.calls as [string, unknown][]
    const channels = calls.map(([ch]) => ch)

    expect(channels).toContain(IPC_CHANNELS.RUN_STEP_STARTED)
    expect(channels).toContain(IPC_CHANNELS.RUN_STEP_COMPLETED)
    expect(channels).toContain(IPC_CHANNELS.RUN_COMPLETED)

    const stepStarted = calls.find(([ch]) => ch === IPC_CHANNELS.RUN_STEP_STARTED)
    expect(stepStarted?.[1]).toMatchObject({ runId, stepName: 'build' })

    const stepCompleted = calls.find(([ch]) => ch === IPC_CHANNELS.RUN_STEP_COMPLETED)
    expect(stepCompleted?.[1]).toMatchObject({ runId, stepName: 'build', success: true })
  })

  it('invoke-model step streams tokens and inserts agent_messages rows', async () => {
    async function* fakeExecute() {
      yield { type: 'token' as const, content: 'Hello', timestamp: Date.now() }
      yield { type: 'token' as const, content: ' world', timestamp: Date.now() }
      yield { type: 'token' as const, content: '', timestamp: Date.now() }
    }
    mockExecute.mockImplementation(fakeExecute)

    const config = makeConfig([
      { type: 'invoke-model', name: 'spec', model: 'llama3', system_prompt: 'You are helpful.' }
    ] as never)

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/test-project',
      taskId,
      runId,
      config,
      pipelineName: 'default'
    })

    const messages = db
      .prepare(`SELECT * FROM agent_messages WHERE run_id = ? AND step_name = ? ORDER BY timestamp ASC`)
      .all(runId, 'spec') as AgentMessage[]

    // Two non-empty tokens
    const tokenMessages = messages.filter((m) => m.type === 'token')
    expect(tokenMessages).toHaveLength(3) // Hello, ' world', ''

    expect(tokenMessages[0].content).toBe('Hello')
    expect(tokenMessages[1].content).toBe(' world')
    expect(tokenMessages[0].role).toBe('assistant')

    // Also emitted via IPC
    const messageCalls = win.webContents.send.mock.calls.filter(
      ([ch]) => ch === IPC_CHANNELS.RUN_MESSAGE
    )
    expect(messageCalls.length).toBeGreaterThanOrEqual(2)
  })

  it('run-shell step executes the command in worktree path', async () => {
    mockSpawn.mockReturnValue(makeFakeChild(0, ['output line'], []))

    const config = makeConfig([
      { type: 'run-shell', name: 'lint', command: 'pnpm lint' }
    ] as never)

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/test-project',
      taskId,
      runId,
      config,
      pipelineName: 'default'
    })

    expect(mockSpawn).toHaveBeenCalledWith(
      'pnpm lint',
      [],
      expect.objectContaining({ cwd: '/tmp/wt', shell: true })
    )

    const rows = db
      .prepare(`SELECT * FROM agent_messages WHERE run_id = ? AND type = 'shell-stdout'`)
      .all(runId) as AgentMessage[]
    expect(rows.length).toBeGreaterThan(0)
    expect(rows[0].content).toBe('output line')
  })

  it('unknown step inserts an info message and does not crash', async () => {
    const config = makeConfig([
      { type: 'unknown-future-step', name: 'mystery' }
    ] as never)

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/test-project',
      taskId,
      runId,
      config,
      pipelineName: 'default'
    })

    const row = db
      .prepare(`SELECT status FROM runs WHERE id = ?`)
      .get(runId) as { status: string }
    expect(row.status).toBe('success')

    const infoMsg = db
      .prepare(`SELECT * FROM agent_messages WHERE run_id = ? AND type = 'info'`)
      .get(runId) as AgentMessage | undefined
    expect(infoMsg).toBeDefined()
    expect(infoMsg?.content).toContain('unknown-future-step')
  })
})
