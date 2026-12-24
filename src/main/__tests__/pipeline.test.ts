import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import { readFileSync } from 'fs'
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

import { executePipeline, resolveGate, registerMcpTool, clearMcpTools } from '../pipeline/runner'

async function waitForChannel(
  win: ReturnType<typeof makeMockWin>,
  channel: string,
  timeoutMs = 1000
): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (win.webContents.send.mock.calls.some(([ch]) => ch === channel)) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for channel ${channel}`)
}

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

  describe('human-gate step', () => {
    it('blocks the run until approved, then completes', async () => {
      const config = makeConfig([
        { type: 'human-gate', name: 'approve-step', prompt: 'Review?' }
      ] as never)

      const pipelinePromise = executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
      })

      await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
      const gateCall = win.webContents.send.mock.calls.find(
        ([ch]) => ch === IPC_CHANNELS.RUN_GATE_PENDING
      )
      expect(gateCall?.[1]).toMatchObject({ runId, stepName: 'approve-step', prompt: 'Review?' })

      expect(resolveGate(runId, 'approve-step', 'approve')).toBe(true)
      await pipelinePromise

      const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
      expect(row.status).toBe('success')
    })

    it('fails the run on reject unless continue_on_error is set', async () => {
      const config = makeConfig([
        { type: 'human-gate', name: 'gate2' }
      ] as never)

      const pipelinePromise = executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
      })

      await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
      resolveGate(runId, 'gate2', 'reject')
      await pipelinePromise

      const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
      expect(row.status).toBe('failed')
    })

    it('continues past a rejected gate when continue_on_error is set', async () => {
      const config = makeConfig([
        { type: 'human-gate', name: 'gate3', continue_on_error: true }
      ] as never)

      const pipelinePromise = executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
      })

      await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
      resolveGate(runId, 'gate3', 'reject')
      await pipelinePromise

      const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
      expect(row.status).toBe('success')
    })

    it('returns false from resolveGate when no gate is pending', () => {
      expect(resolveGate(runId, 'no-such-step', 'approve')).toBe(false)
    })
  })

  describe('invoke-model step with mcp_servers', () => {
    afterEach(() => {
      clearMcpTools()
    })

    it('routes a tool-call through the tool loop and records tool-call/tool-result messages', async () => {
      registerMcpTool({
        name: 'echo',
        call: async (args) => ({ content: `echoed:${String(args.text)}` })
      })

      async function* fakeExecute() {
        yield {
          type: 'tool-call' as const,
          content: JSON.stringify({ id: '1', name: 'echo', args: { text: 'hi' } }),
          timestamp: Date.now()
        }
      }
      mockExecute.mockImplementation(fakeExecute)

      const config = makeConfig([
        { type: 'invoke-model', name: 'agent', model: 'llama3', mcp_servers: ['echo'] }
      ] as never)

      await executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
      })

      const messages = db
        .prepare(`SELECT * FROM agent_messages WHERE run_id = ? AND step_name = ? ORDER BY timestamp ASC`)
        .all(runId, 'agent') as AgentMessage[]

      const toolCall = messages.find((m) => m.type === 'tool-call')
      const toolResult = messages.find((m) => m.type === 'tool-result')
      expect(toolCall).toBeDefined()
      expect(toolResult).toBeDefined()
      if (toolResult == null) throw new Error('unreachable')
      expect(JSON.parse(toolResult.content)).toMatchObject({ id: '1', name: 'echo', content: 'echoed:hi' })
    })

    it('carries images through on an image-bearing tool result', async () => {
      registerMcpTool({
        name: 'screenshot',
        call: async () => ({
          content: 'done',
          images: [{ name: 'shot.png', dataUrl: 'data:image/png;base64,AAAA' }]
        })
      })

      async function* fakeExecute() {
        yield {
          type: 'tool-call' as const,
          content: JSON.stringify({ id: '2', name: 'screenshot', args: {} }),
          timestamp: Date.now()
        }
      }
      mockExecute.mockImplementation(fakeExecute)

      const config = makeConfig([
        { type: 'invoke-model', name: 'agent2', model: 'llama3', mcp_servers: ['screenshot'] }
      ] as never)

      await executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
      })

      const toolResult = db
        .prepare(`SELECT * FROM agent_messages WHERE run_id = ? AND step_name = ? AND type = 'tool-result'`)
        .get(runId, 'agent2') as AgentMessage | undefined

      expect(toolResult).toBeDefined()
      if (toolResult == null) throw new Error('unreachable')
      const persistedImages = JSON.parse(toolResult.images as unknown as string) as Array<{
        name: string
        filePath: string
      }>
      expect(persistedImages).toHaveLength(1)
      expect(persistedImages[0].name).toBe('shot.png')
      expect(readFileSync(persistedImages[0].filePath).toString('base64')).toBe('AAAA')
    })

    it('does not route through the tool loop when mcp_servers is absent', async () => {
      async function* fakeExecute() {
        yield { type: 'token' as const, content: 'plain', timestamp: Date.now() }
      }
      mockExecute.mockImplementation(fakeExecute)

      const config = makeConfig([
        { type: 'invoke-model', name: 'agent3', model: 'llama3' }
      ] as never)

      await executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
      })

      const messages = db
        .prepare(`SELECT * FROM agent_messages WHERE run_id = ? AND step_name = ?`)
        .all(runId, 'agent3') as AgentMessage[]
      expect(messages.every((m) => m.type === 'token')).toBe(true)
    })
  })

  describe('if-grade-below step', () => {
    function configWithBranches(threshold: string) {
      return {
        ...makeConfig(),
        pipelines: {
          default: {
            steps: [
              { type: 'invoke-model', name: 'agent', model: 'llama3' },
              {
                type: 'if-grade-below',
                name: 'check',
                dimension: 'd1',
                threshold,
                then_pipeline: 'fix',
                else_pipeline: 'ok'
              }
            ]
          },
          fix: { steps: [{ type: 'run-shell', name: 'fix-step', command: 'echo fix' }] },
          ok: { steps: [{ type: 'run-shell', name: 'ok-step', command: 'echo ok' }] }
        }
      } as never
    }

    it('routes to then_pipeline when the graded dimension is below threshold', async () => {
      mockSpawn.mockReturnValue(makeFakeChild(0, ['fixing']))
      mockExecute.mockImplementation(async function* (step: { name: string }) {
        if (step.name === 'grading') {
          yield {
            type: 'token' as const,
            content: JSON.stringify([{ dimension: 'd1', grade: 'D', rationale: 'poor' }]),
            timestamp: Date.now()
          }
        } else {
          yield { type: 'token' as const, content: 'ok', timestamp: Date.now() }
        }
      })

      await executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config: configWithBranches('C'), pipelineName: 'default'
      })

      const fixMessages = db
        .prepare(`SELECT * FROM agent_messages WHERE run_id = ? AND step_name = ?`)
        .all(runId, 'fix-step') as AgentMessage[]
      expect(fixMessages.length).toBeGreaterThan(0)
    })

    it('routes to else_pipeline when the graded dimension meets threshold', async () => {
      mockSpawn.mockReturnValue(makeFakeChild(0, ['all good']))
      mockExecute.mockImplementation(async function* (step: { name: string }) {
        if (step.name === 'grading') {
          yield {
            type: 'token' as const,
            content: JSON.stringify([{ dimension: 'd1', grade: 'A', rationale: 'great' }]),
            timestamp: Date.now()
          }
        } else {
          yield { type: 'token' as const, content: 'ok', timestamp: Date.now() }
        }
      })

      await executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config: configWithBranches('C'), pipelineName: 'default'
      })

      const okMessages = db
        .prepare(`SELECT * FROM agent_messages WHERE run_id = ? AND step_name = ?`)
        .all(runId, 'ok-step') as AgentMessage[]
      expect(okMessages.length).toBeGreaterThan(0)
    })
  })

  describe('automatic trigger orchestrator', () => {
    function configWithAutoTrigger() {
      return {
        ...makeConfig([{ type: 'invoke-model', name: 'agent', model: 'llama3' }] as never),
        improvement_loop: {
          dimensions: [
            { name: 'spec_adherence', trigger_rewrite_below: 'C', on_trigger: ['notify_user'] }
          ],
          triggers: { after_every: true }
        }
      } as never
    }

    it('grades the run and dispatches notify_user when after_every fires', async () => {
      mockExecute.mockImplementation(async function* (step: { name: string }) {
        if (step.name === 'grading') {
          yield {
            type: 'token' as const,
            content: JSON.stringify([{ dimension: 'spec_adherence', grade: 'D', rationale: 'missed AC' }]),
            timestamp: Date.now()
          }
        } else {
          yield { type: 'token' as const, content: 'ok', timestamp: Date.now() }
        }
      })

      await executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config: configWithAutoTrigger(), pipelineName: 'default'
      })

      const notification = db.prepare('SELECT * FROM notifications WHERE run_id = ?').get(runId) as
        | { dimension: string; grade: string }
        | undefined
      expect(notification?.dimension).toBe('spec_adherence')
      expect(notification?.grade).toBe('D')
    })

    it('does not grade automatically when only manual is configured', async () => {
      mockExecute.mockImplementation(async function* () {
        yield { type: 'token' as const, content: 'ok', timestamp: Date.now() }
      })

      const config = {
        ...makeConfig([{ type: 'invoke-model', name: 'agent', model: 'llama3' }] as never),
        improvement_loop: {
          dimensions: [{ name: 'spec_adherence', trigger_rewrite_below: 'C', on_trigger: ['notify_user'] }],
          triggers: { manual: true }
        }
      } as never

      await executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
      })

      const notification = db.prepare('SELECT * FROM notifications WHERE run_id = ?').get(runId)
      expect(notification).toBeUndefined()
    })
  })
})
