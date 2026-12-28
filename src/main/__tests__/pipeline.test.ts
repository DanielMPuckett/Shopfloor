import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import { readFileSync } from 'fs'
import { getDatabase } from '../db/database'
import type Database from 'better-sqlite3'
import type { AgentMessage } from '../../shared/ipc-types'
import type { PipelineStep } from '../../shared/pipeline-types'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import { recordRunMerge, getPendingSuggestions } from '../game/held-after-merge'
import { saveToolingConfig } from '../game/tech-debt/tooling-resolver'

// ---------------------------------------------------------------------------
// Hoist mock handles so they can be referenced inside vi.mock factories
// ---------------------------------------------------------------------------
const {
  mockCleanup,
  mockExecute,
  mockSpawn,
  mockExecFile,
  mockWriteBranchOutput,
  mockCheckAndAutoClearQuestsForRun,
  mockGenerateChallenge,
  mockSyncBossesForProject
} = vi.hoisted(() => ({
  mockCleanup: vi.fn().mockResolvedValue(undefined),
  mockExecute: vi.fn(),
  mockSpawn: vi.fn(),
  mockExecFile: vi.fn(),
  mockWriteBranchOutput: vi.fn().mockResolvedValue({
    mode: 'local',
    branchName: 'shopfloor/run-abc',
    branchUrl: null,
    prUrl: null
  }),
  mockCheckAndAutoClearQuestsForRun: vi.fn(),
  mockGenerateChallenge: vi.fn().mockResolvedValue(null),
  mockSyncBossesForProject: vi.fn()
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
  execFile: (...args: unknown[]) => mockExecFile(...args)
}))

// ---------------------------------------------------------------------------
// Mock branch-output so pipeline tests don't perform real git/gh calls
// ---------------------------------------------------------------------------
vi.mock('../output/branch-output', () => ({
  hasChanges: async () => true,
  saveUnfinishedWork: async () => false,
  writeBranchOutput: (...args: unknown[]) => mockWriteBranchOutput(...args)
}))

// ---------------------------------------------------------------------------
// Mock quest-service / critic-agent — M5-09 changes-requested fix: these must
// NOT fire for an evaluation run (see `isEvaluation` gating tests below), and
// spying on them (rather than letting the real implementations run against
// the in-memory db) is what lets the regression test assert zero calls.
// ---------------------------------------------------------------------------
vi.mock('../game/quest-service', () => ({
  checkAndAutoClearQuestsForRun: (...args: unknown[]) => mockCheckAndAutoClearQuestsForRun(...args)
}))
vi.mock('../game/critic-agent', () => ({
  generateChallenge: (...args: unknown[]) => mockGenerateChallenge(...args)
}))

// ---------------------------------------------------------------------------
// Spy-wrap (not replace) syncBossesForProject — M5-12's evaluation-exclusion
// test needs to assert call count, but the real-completion-path test needs
// the real implementation to actually spawn a boss into the test db, so this
// delegates to the real function while still recording calls.
// ---------------------------------------------------------------------------
vi.mock('../game/boss-fight-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../game/boss-fight-service')>()
  return {
    ...actual,
    syncBossesForProject: (...args: Parameters<typeof actual.syncBossesForProject>) => {
      mockSyncBossesForProject(...args)
      return actual.syncBossesForProject(...args)
    }
  }
})

/** Configures mockExecFile to respond to `git blame --porcelain` with a fixed introducing sha. */
function setupGitBlameMock(sha: string | null): void {
  mockExecFile.mockImplementation((...args: unknown[]) => {
    const callback = args[args.length - 1] as (
      err: Error | null,
      out?: { stdout: string; stderr: string }
    ) => void
    if (sha == null) {
      callback(new Error('git blame failed'))
    } else {
      callback(null, { stdout: `${sha} 1 5 1\n`, stderr: '' })
    }
  })
}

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

function makeConfig(steps: PipelineStep[] = [{ type: 'run-shell', name: 'work', command: 'echo work' }]) {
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
    // M5-12: pre-seed an empty tooling config by default so the boss-fight
    // scan's fallback (`detectLanguages`, real synchronous fs access against
    // this fixture's non-existent '/tmp/test-project' path) is never
    // exercised by tests that don't care about it — only the two tests that
    // specifically target the scan override this with their own config.
    saveToolingConfig(db, { tools: [] })
    win = makeMockWin()
    mockCleanup.mockReset().mockResolvedValue(undefined)
    mockSpawn.mockReset().mockImplementation(() => makeFakeChild(0))
    mockExecute.mockReset()
    mockWriteBranchOutput.mockReset().mockResolvedValue({
      mode: 'local',
      branchName: 'shopfloor/run-abc',
      branchUrl: null,
      prUrl: null
    })
    mockCheckAndAutoClearQuestsForRun.mockReset()
    mockGenerateChallenge.mockReset().mockResolvedValue(null)
    mockSyncBossesForProject.mockReset()
    mockExecFile.mockReset()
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

  // M5-09 changes-requested fix: evaluation runs must not trigger real-world
  // side effects (branch/PR push, quest XP, mastery challenge). Regression
  // check in both directions — see the companion 'isEvaluation: false' test
  // right below for the normal-run side.
  it('does NOT call writeBranchOutput/checkAndAutoClearQuestsForRun/generateChallenge for an evaluation run', async () => {
    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/test-project',
      taskId,
      runId,
      config: makeConfig(),
      pipelineName: 'default',
      isEvaluation: true
    })

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')

    expect(mockWriteBranchOutput).not.toHaveBeenCalled()
    expect(mockCheckAndAutoClearQuestsForRun).not.toHaveBeenCalled()
    expect(mockGenerateChallenge).not.toHaveBeenCalled()
  })

  it('still calls writeBranchOutput/checkAndAutoClearQuestsForRun/generateChallenge for a normal (non-evaluation) run', async () => {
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
      // isEvaluation omitted, same as every real caller today
    })

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')

    expect(mockWriteBranchOutput).toHaveBeenCalledOnce()
    expect(mockCheckAndAutoClearQuestsForRun).toHaveBeenCalledOnce()
    expect(mockGenerateChallenge).toHaveBeenCalledOnce()
  })

  // M5-12: the boss-fight static-analysis scan is gated the same way as the
  // other external-world post-run side effects — an evaluation run must not
  // trigger it.
  it('does NOT run the boss-fight static-analysis scan for an evaluation run', async () => {
    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/test-project',
      taskId,
      runId,
      config: makeConfig(),
      pipelineName: 'default',
      isEvaluation: true
    })

    expect(mockSyncBossesForProject).not.toHaveBeenCalled()
  })

  it('runs the boss-fight static-analysis scan exactly once for a normal (non-evaluation) run', async () => {
    saveToolingConfig(db, { tools: [] })
    mockSpawn.mockImplementation(() => makeFakeChild(0))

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

    expect(mockSyncBossesForProject).toHaveBeenCalledOnce()
  })

  // M5-12: real completion-path test — a real run through `executePipeline`
  // produces a static-analysis finding that blames back to a line last
  // touched by a known merged run, and a real suggested attribution appears
  // via `getPendingSuggestions`, reached only through the live
  // `executePipeline` -> `syncBossesForProject` -> `recordMergeAttributionSuggestions`
  // chain — never by calling `recordMergeAttributionSuggestions` directly.
  it('produces a real suggested merge attribution via the live completion path', async () => {
    // A separate, already-merged run whose merge commit is the one the new
    // finding's git-blame will resolve to.
    const mergedTaskId = crypto.randomUUID()
    const mergedRunId = crypto.randomUUID()
    seedTask(db, mergedTaskId, projectId)
    seedRun(db, mergedRunId, mergedTaskId)
    const introducingSha = 'a'.repeat(40)
    recordRunMerge(db, mergedRunId, introducingSha)

    // A pre-resolved tooling config so the scan doesn't need real disk
    // language-detection for a project path that doesn't exist on disk.
    saveToolingConfig(db, {
      tools: [{ language: 'javascript', command: 'npx eslint . --format json' }]
    })

    // The lint tool's stdout: one real finding at src/app.ts:5.
    const eslintOutput = JSON.stringify([
      {
        filePath: 'src/app.ts',
        messages: [{ line: 5, severity: 2, ruleId: 'no-unused-vars', message: 'x is unused' }]
      }
    ])
    mockSpawn.mockImplementation(() => makeFakeChild(0, [eslintOutput]))

    // git blame on that line resolves to the merged run's commit sha.
    setupGitBlameMock(introducingSha)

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

    expect(mockSyncBossesForProject).toHaveBeenCalledOnce()

    const pending = getPendingSuggestions(db)
    expect(pending).toHaveLength(1)
    expect(pending[0].runId).toBe(mergedRunId)
    expect(pending[0].mergeCommitSha).toBe(introducingSha)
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

  it('keeps a successful run successful when removing its worktree fails', async () => {
    mockSpawn.mockImplementation(() => makeFakeChild(0))
    mockCleanup.mockRejectedValue(new Error('worktree is locked'))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/test-project',
      taskId,
      runId,
      config: makeConfig([{ type: 'run-shell', name: 'build', command: 'echo hello' }] as never),
      pipelineName: 'default'
    })

    expect(db.prepare('SELECT status, error FROM runs WHERE id = ?').get(runId)).toEqual({
      status: 'success',
      error: null
    })
    expect(mockCleanup).toHaveBeenCalledOnce()
    logged.mockRestore()
  })

  it('emits RUN_STEP_STARTED, RUN_STEP_COMPLETED, and RUN_COMPLETED events', async () => {
    // A simple run-shell step
    mockSpawn.mockImplementation(() => makeFakeChild(0))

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
    mockSpawn.mockImplementation(() => makeFakeChild(0, ['output line'], []))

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
      registerMcpTool('echo', {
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
      registerMcpTool('screenshot', {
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

    it('only exposes tools whose server the step declared, even when other servers are registered', async () => {
      // Two tools under two different server names; the step below only
      // declares one of them.
      registerMcpTool('serverA', {
        name: 'toolA',
        call: async () => ({ content: 'from-a' })
      })
      registerMcpTool('serverB', {
        name: 'toolB',
        call: async () => ({ content: 'from-b' })
      })

      async function* fakeExecute() {
        yield {
          type: 'tool-call' as const,
          content: JSON.stringify({ id: '1', name: 'toolA', args: {} }),
          timestamp: Date.now()
        }
        yield {
          type: 'tool-call' as const,
          content: JSON.stringify({ id: '2', name: 'toolB', args: {} }),
          timestamp: Date.now()
        }
      }
      mockExecute.mockImplementation(fakeExecute)

      const config = makeConfig([
        { type: 'invoke-model', name: 'agent4', model: 'llama3', mcp_servers: ['serverA'] }
      ] as never)

      await executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
      })

      const messages = db
        .prepare(`SELECT * FROM agent_messages WHERE run_id = ? AND step_name = ? ORDER BY timestamp ASC`)
        .all(runId, 'agent4') as AgentMessage[]

      const resultForA = messages.find((m) => m.type === 'tool-result' && JSON.parse(m.content).id === '1')
      const errorForB = messages.find((m) => m.type === 'error')

      expect(resultForA).toBeDefined()
      if (resultForA == null) throw new Error('unreachable')
      expect(JSON.parse(resultForA.content)).toMatchObject({ id: '1', name: 'toolA', content: 'from-a' })

      expect(errorForB).toBeDefined()
      if (errorForB == null) throw new Error('unreachable')
      expect(errorForB.content).toBe('No MCP tool named "toolB" is attached to this step')

      // toolB must never have been called despite being globally registered.
      expect(messages.some((m) => m.type === 'tool-result' && JSON.parse(m.content).name === 'toolB')).toBe(false)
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
      mockSpawn.mockImplementation(() => makeFakeChild(0, ['fixing']))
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
      mockSpawn.mockImplementation(() => makeFakeChild(0, ['all good']))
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

  // -------------------------------------------------------------------------
  // M1-10 — migration regression sweep. Every pipeline above is authored as a
  // flat `steps: [...]` array (pre-Milestone-1 shape) and reaches the runner
  // through `executePipeline` -> `runGraph`, which auto-migrates it to a
  // graph via `ensureGraph`/`migratePipelineToGraph` before executing it —
  // same path as every test in this file. These three additionally pin down
  // the one behavior the rest of the file never isolated on its own: that a
  // *3+ step purely sequential* flat pipeline still runs in declared order,
  // still stops on a step failure (propagating pass/fail identically to the
  // pre-graph `runSteps` walk), and still honors `continue_on_error` to reach
  // every subsequent step when a step fails.
  // -------------------------------------------------------------------------
  describe('M1-10 migration regression sweep — flat multi-step order/outcome', () => {
    function stepStartedOrder(): string[] {
      return (win.webContents.send.mock.calls as [string, { stepName: string }][])
        .filter(([ch]) => ch === IPC_CHANNELS.RUN_STEP_STARTED)
        .map(([, payload]) => payload.stepName)
    }

    function stepCompletedOutcomes(): Array<{ stepName: string; success: boolean }> {
      return (win.webContents.send.mock.calls as [string, { stepName: string; success: boolean }][])
        .filter(([ch]) => ch === IPC_CHANNELS.RUN_STEP_COMPLETED)
        .map(([, payload]) => ({ stepName: payload.stepName, success: payload.success }))
    }

    it('runs a 3-step flat run-shell pipeline in declared order after auto-migration', async () => {
      mockSpawn.mockImplementation(() => makeFakeChild(0))

      const config = makeConfig([
        { type: 'run-shell', name: 'step1', command: 'echo one' },
        { type: 'run-shell', name: 'step2', command: 'echo two' },
        { type: 'run-shell', name: 'step3', command: 'echo three' }
      ] as never)

      await executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
      })

      expect(stepStartedOrder()).toEqual(['step1', 'step2', 'step3'])
      expect(stepCompletedOutcomes()).toEqual([
        { stepName: 'step1', success: true },
        { stepName: 'step2', success: true },
        { stepName: 'step3', success: true }
      ])

      const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
      expect(row.status).toBe('success')
    })

    it('stops before any step after a failing one, same as the pre-graph flat executor', async () => {
      mockSpawn.mockImplementation((command: unknown) =>
        makeFakeChild(String(command).includes('two') ? 1 : 0)
      )

      const config = makeConfig([
        { type: 'run-shell', name: 'step1', command: 'echo one' },
        { type: 'run-shell', name: 'step2', command: 'echo two' },
        { type: 'run-shell', name: 'step3', command: 'echo three' }
      ] as never)

      await executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
      })

      // step3 must never have started — the failure on step2 halts forward
      // propagation along the migrated graph's linear edge chain exactly as
      // the old flat loop would have stopped at step2.
      expect(stepStartedOrder()).toEqual(['step1', 'step2'])
      expect(stepCompletedOutcomes()).toEqual([
        { stepName: 'step1', success: true },
        { stepName: 'step2', success: false }
      ])

      const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
      expect(row.status).toBe('failed')
    })

    it('continue_on_error on the failing step still reaches every subsequent step in order', async () => {
      mockSpawn.mockImplementation((command: unknown) =>
        makeFakeChild(String(command).includes('two') ? 1 : 0)
      )

      const config = makeConfig([
        { type: 'run-shell', name: 'step1', command: 'echo one' },
        { type: 'run-shell', name: 'step2', command: 'echo two', continue_on_error: true },
        { type: 'run-shell', name: 'step3', command: 'echo three' }
      ] as never)

      await executePipeline({
        db, globalDb: db, win: win as never, projectId,
        projectPath: '/tmp/test-project', taskId, runId, config, pipelineName: 'default'
      })

      expect(stepStartedOrder()).toEqual(['step1', 'step2', 'step3'])
      expect(stepCompletedOutcomes()).toEqual([
        { stepName: 'step1', success: true },
        { stepName: 'step2', success: true },
        { stepName: 'step3', success: true }
      ])

      const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
      expect(row.status).toBe('success')
    })
  })
})
