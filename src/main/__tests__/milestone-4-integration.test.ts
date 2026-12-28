import { defined } from '../../shared/testing/defined'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { getDatabase } from '../db/database'
import type Database from 'better-sqlite3'
import type { GraphNode, Edge, EntryPoint, ShopfloorConfig } from '../../shared/pipeline-types'
import { providerRegistry } from '../providers/registry'

// ---------------------------------------------------------------------------
// M4-10 — integration & regression sweep.
//
// Every M4 ticket (M4-01..M4-09) already has its own reviewed unit/isolated
// coverage (terminal-tool.test.ts, graph-runner.test.ts's M4-03 describe
// block, worktree.test.ts, file-service.test.ts). This file does not re-test
// any of that in isolation — it composes them through the real code paths
// each ticket's own tests could not reach alone:
//
//  1. An `invoke-model` step with `mcp_servers: ['shopfloor-terminal']`
//     actually dispatches `terminal_exec` through a real `executePipeline`
//     run (not a hand-called `runToolLoop`), while a sibling step in the
//     *same* run that never declares that server has its own identical
//     tool-call attempt go nowhere — gating (M4-02) proven against the real
//     per-step dispatch path (M4-03), not the unit test either ticket wrote
//     alone.
//  2. The real `createWorktree` (M1-05/M4-06) feeds a worktree path into
//     `startDevServer`/`getDevServerStatus` (M4-06/M4-07), `file-service`'s
//     `writeFile`/`readFileAtHead` (M4-05), and `getSessionForRun` (M4-09) —
//     all four reading/writing the *same* handle, not four separate fixtures
//     that happen to each pass their own ticket's test.
//
// Mocking strategy: only the process boundary this app always draws when
// testing the real worktree/pipeline code (electron, child_process, the
// provider registry, the output-writing side effect) is replaced — never
// `../worktree/manager`, `../worktree/dev-server`, or `../files/file-service`
// themselves, since those are exactly the real code this sweep exists to
// prove composes. `child_process.execFile` stands in for git the same way
// `worktree.test.ts` already does (a callback-style fake, not a real repo);
// `spawn` stands in for both the one-shot `terminal_exec`/shell processes and
// the long-lived dev-server process, matching `graph-runner.test.ts`'s and
// `worktree.test.ts`'s own conventions respectively.
// ---------------------------------------------------------------------------

const { mockExecFile, mockSpawn, gitShowState } = vi.hoisted(() => ({
  mockExecFile: vi.fn(),
  mockSpawn: vi.fn(),
  gitShowState: { stdout: '' }
}))

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))

vi.mock('../providers/registry', () => ({
  providerRegistry: { get: vi.fn(() => ({ name: 'ollama', execute: vi.fn() })) }
}))

vi.mock('child_process', () => ({
  execFile: (...args: unknown[]) => mockExecFile(...args),
  spawn: (...args: unknown[]) => mockSpawn(...args)
}))

vi.mock('../output/branch-output', () => ({
  hasChanges: vi.fn(async () => true),
  saveUnfinishedWork: vi.fn(async () => false),
  writeBranchOutput: vi.fn().mockResolvedValue({ mode: 'local', branchName: 'b', branchUrl: null, prUrl: null })
}))

// execFileAsync (util.promisify(execFile)) is called with or without an
// options object before the callback, same ambiguity worktree.test.ts's own
// comment flags — grab whichever trailing arg is actually the callback, and
// branch on whether this is file-service's `git show HEAD:<path>` call
// (answered from `gitShowState`) or any other git/script invocation
// (answered as a trivial success).
function defaultExecFileMock(): void {
  mockExecFile.mockImplementation((...args: unknown[]) => {
    const callback = args[args.length - 1] as (err: null, out: { stdout: string; stderr: string }) => void
    const cmdArgs = args[1]
    if (Array.isArray(cmdArgs) && cmdArgs.includes('show')) {
      callback(null, { stdout: gitShowState.stdout, stderr: '' })
    } else {
      callback(null, { stdout: '', stderr: '' })
    }
  })
}

// A one-shot process (terminal_exec, a shell step): emits optional stdout
// then closes with `exitCode`.
function makeOneShotChild(exitCode = 0, stdout = ''): EventEmitter & {
  stdout: PassThrough
  stderr: PassThrough
  pid: number
} {
  const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough; pid: number }
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.pid = 4242
  setImmediate(() => {
    if (stdout) child.stdout.write(stdout)
    child.stdout.end()
    child.stderr.end()
    setImmediate(() => child.emit('close', exitCode))
  })
  return child
}

// A long-lived process (a dev server): has a pid immediately, never exits on
// its own — only `kill()` (called by `stopDevServer`) ends it.
function makeLiveChild(pid = 5151): EventEmitter & {
  stdout: PassThrough
  stderr: PassThrough
  pid: number
  kill: ReturnType<typeof vi.fn>
} {
  const child = new EventEmitter() as EventEmitter & {
    stdout: PassThrough
    stderr: PassThrough
    pid: number
    kill: ReturnType<typeof vi.fn>
  }
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.pid = pid
  child.kill = vi.fn(() => {
    child.emit('exit', 0)
  })
  return child
}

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
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at) VALUES (?, ?, 't', '', 'pending', ?, ?)`
  ).run(taskId, projectId, now, now)
}
function seedRun(db: Database.Database, runId: string, taskId: string): void {
  db.prepare("INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'pending')").run(runId, taskId)
}

function invokeModelNode(id: string, name: string, opts: Partial<GraphNode> = {}): GraphNode {
  return {
    id,
    name,
    step: { type: 'invoke-model', name, model: 'ollama/x' },
    inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
    outputPorts: [{ id: 'out', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
    rules: [],
    ...opts
  }
}

function makeGraphConfig(nodes: GraphNode[], edges: Edge[], entryPoints: EntryPoint[]): ShopfloorConfig {
  return {
    version: 1,
    project: { name: 'test', max_worktrees: 2, output: { mode: 'local' } },
    pipelines: { default: { steps: nodes.map((n) => n.step), nodes, edges, entryPoints } },
    gates: {},
    environment: { ports: [] },
    improvement_loop: { dimensions: [], triggers: { manual: true } }
  } as unknown as ShopfloorConfig
}

function makeMockWin() {
  return { webContents: { send: vi.fn() } }
}

describe('Milestone 4 — integration & regression sweep (M4-10)', () => {
  let scratchRoot: string

  beforeEach(() => {
    scratchRoot = mkdtempSync(join(tmpdir(), 'shopfloor-m4-integration-'))
    defaultExecFileMock()
    gitShowState.stdout = ''
  })

  afterEach(() => {
    rmSync(scratchRoot, { recursive: true, force: true })
    vi.mocked(providerRegistry.get).mockReset()
  })

  // -------------------------------------------------------------------------
  // 1. M4-02 gating + M4-03 terminal_exec, through a real executePipeline run.
  // -------------------------------------------------------------------------
  it('a step with shopfloor-terminal attached really runs terminal_exec; a sibling step without it cannot', async () => {
    const { executePipeline } = await import('../pipeline/runner')

    const db = getDatabase(':memory:')
    const projectId = crypto.randomUUID()
    const taskId = crypto.randomUUID()
    const runId = crypto.randomUUID()
    seedProject(db, projectId)
    seedTask(db, taskId, projectId)
    seedRun(db, runId, taskId)
    const win = makeMockWin()

    mockSpawn.mockReset().mockImplementation((command: string) => {
      // Only the attached step's command should ever actually be spawned —
      // asserted below via mockSpawn's own call list.
      if (command.includes('gated-ok')) return makeOneShotChild(0, 'gated-ok\n')
      return makeOneShotChild(0)
    })

    // One provider mock, branching on which step is calling it — the real
    // per-step `mcp_servers` gating in runner.ts (not this mock) is what
    // decides whether the identical tool-call attempt actually executes.
    vi.mocked(providerRegistry.get).mockReturnValue({
      name: 'test-provider',
      execute: (step: { name: string }) =>
        (async function* () {
          const command = step.name === 'with-tool' ? 'echo gated-ok' : 'echo should-not-run'
          yield {
            type: 'tool-call' as const,
            content: JSON.stringify({ id: `t-${step.name}`, name: 'terminal_exec', args: { command } }),
            timestamp: Date.now()
          }
          yield { type: 'token' as const, content: 'done', timestamp: Date.now() }
        })()
    })

    const withTool = invokeModelNode('with-tool', 'with-tool', {
      step: { type: 'invoke-model', name: 'with-tool', model: 'test-provider/x', mcp_servers: ['shopfloor-terminal'] }
    })
    const withoutTool = invokeModelNode('without-tool', 'without-tool', {
      step: { type: 'invoke-model', name: 'without-tool', model: 'test-provider/x' }
    })
    const entryPoints: EntryPoint[] = [
      { id: 'entry-with', kind: 'manual', targetNodeId: 'with-tool' },
      { id: 'entry-without', kind: 'manual', targetNodeId: 'without-tool' }
    ]
    const config = makeGraphConfig([withTool, withoutTool], [], entryPoints)

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: join(scratchRoot, 'gating-project'),
      taskId,
      runId,
      config,
      pipelineName: 'default'
    })

    // The attached step really dispatched terminal_exec: a real spawn
    // happened for its command, and the tool-result actually carries that
    // command's real stdout back, round-tripped through the whole dispatch
    // path (runToolLoop -> createTerminalExecTool -> spawn -> JSON result).
    expect(mockSpawn).toHaveBeenCalledWith('echo gated-ok', [], expect.objectContaining({ shell: true }))
    const withToolMessages = db
      .prepare(`SELECT * FROM agent_messages WHERE run_id = ? AND step_name = 'with-tool' ORDER BY timestamp ASC`)
      .all(runId) as { type: string; content: string }[]
    const withToolResult = withToolMessages.find((m) => m.type === 'tool-result')
    expect(withToolResult).toBeDefined()
    const decodedResult = JSON.parse(defined(withToolResult).content) as { content: string }
    expect(JSON.parse(decodedResult.content)).toMatchObject({ stdout: 'gated-ok\n', exitCode: 0 })

    // The sibling step's identical tool-call attempt never actually ran:
    // no spawn for its command, and no tool-result message was ever
    // produced for it — the gate (M4-02) held through the real dispatch
    // path, not just in the unit test that first proved it.
    expect(mockSpawn).not.toHaveBeenCalledWith('echo should-not-run', expect.anything(), expect.anything())
    const withoutToolMessages = db
      .prepare(`SELECT * FROM agent_messages WHERE run_id = ? AND step_name = 'without-tool' ORDER BY timestamp ASC`)
      .all(runId) as { type: string }[]
    expect(withoutToolMessages.some((m) => m.type === 'tool-call')).toBe(true)
    expect(withoutToolMessages.some((m) => m.type === 'tool-result')).toBe(false)

    const runStatus = (db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }).status
    expect(runStatus).toBe('success')

    db.close()
  })

  // -------------------------------------------------------------------------
  // 2. A real createWorktree handle feeds startDevServer/getDevServerStatus
  //    (M4-06/M4-07), file-service's writeFile/readFileAtHead (M4-05), and
  //    getSessionForRun (M4-09) — then cleanup() stops the dev server
  //    automatically alongside the existing teardown script (M4-06).
  // -------------------------------------------------------------------------
  it('composes createWorktree with the dev server, file-service, and getSessionForRun, then tears it all down', async () => {
    const { createWorktree, getSessionForRun } = await import('../worktree/manager')
    const { startDevServer, getDevServerStatus } = await import('../worktree/dev-server')
    const { writeFile, readFile, readFileAtHead } = await import('../files/file-service')

    const db = getDatabase(':memory:')
    const projectId = crypto.randomUUID()
    const taskId = crypto.randomUUID()
    const runId = crypto.randomUUID()
    seedProject(db, projectId)
    seedTask(db, taskId, projectId)
    seedRun(db, runId, taskId)

    const projectPath = join(scratchRoot, 'dev-server-project')

    const config: ShopfloorConfig = {
      version: 1,
      project: { name: 'test', max_worktrees: 2, output: { mode: 'local' } },
      pipelines: { default: { steps: [] } },
      gates: {},
      environment: {
        ports: [],
        start: { unix: 'fake-dev-server', windows: 'fake-dev-server' },
        teardown: { unix: 'fake-teardown', windows: 'fake-teardown' }
      },
      improvement_loop: { dimensions: [], triggers: { manual: true } }
    } as unknown as ShopfloorConfig

    let liveChild: ReturnType<typeof makeLiveChild> | undefined
    mockSpawn.mockReset().mockImplementation((command: string) => {
      liveChild = makeLiveChild()
      void command
      return liveChild
    })

    // 1 (M4-06) — a real worktree handle.
    const handle = await createWorktree({ db, projectPath, projectId, runId, config })
    expect(handle.path).toContain(runId)

    // 2 (M4-06/M4-07) — starting the dev server for that handle assigns a
    // real, isolated port and is reported running.
    const devHandle = startDevServer({
      db,
      worktreeSessionId: handle.session.id,
      worktreePath: handle.path,
      config,
      baseEnv: {}
    })
    expect(devHandle).not.toBeNull()
    expect(typeof defined(devHandle).port).toBe('number')
    expect(mockSpawn).toHaveBeenCalledWith('fake-dev-server', [], expect.objectContaining({ cwd: handle.path }))

    const statusWhileRunning = getDevServerStatus(db, handle.session.id)
    expect(statusWhileRunning).not.toBeNull()
    expect(defined(statusWhileRunning).running).toBe(true)
    expect(defined(statusWhileRunning).port).toBe(defined(devHandle).port)

    // 3 (M4-09) — the same handle's session resolves by run id.
    const sessionForRun = getSessionForRun(db, runId)
    expect(sessionForRun).not.toBeNull()
    expect(defined(sessionForRun).id).toBe(handle.session.id)
    expect(defined(sessionForRun).path).toBe(handle.path)

    // 4 (M4-05) — a write-then-diff-read round trip against that same
    // worktree path, not a hand-rolled temp dir. `gitShowState.stdout`
    // stands in for the file's real HEAD content (git itself is mocked,
    // same as every other write in this handle's own creation above) —
    // deliberately different from what's about to be written, so the two
    // reads can only agree if each is really reading what it claims to.
    gitShowState.stdout = 'original head content\n'
    writeFile(handle.path, 'src/app.ts', 'new working-copy content\n')

    const liveRead = readFile(handle.path, 'src/app.ts')
    expect(liveRead.binary).toBe(false)
    expect(liveRead.content).toBe('new working-copy content\n')

    const headRead = await readFileAtHead(handle.path, 'src/app.ts')
    expect(headRead).toBe('original head content\n')
    expect(headRead).not.toBe(liveRead.content)

    // 5 (M4-06) — tearing the worktree down stops the dev server
    // automatically, alongside (not instead of) the existing teardown
    // script, and the session itself is marked completed, not deleted —
    // still resolvable by getSessionForRun (M4-09) afterward.
    await handle.cleanup()

    expect(defined(liveChild).kill).toHaveBeenCalledTimes(1)
    const statusAfterCleanup = getDevServerStatus(db, handle.session.id)
    expect(statusAfterCleanup).not.toBeNull()
    expect(defined(statusAfterCleanup).running).toBe(false)

    const teardownCall = mockExecFile.mock.calls.find((c) => c[0] === 'fake-teardown')
    expect(teardownCall).toBeDefined()

    const sessionAfterCleanup = getSessionForRun(db, runId)
    expect(sessionAfterCleanup).not.toBeNull()
    expect(defined(sessionAfterCleanup).status).toBe('completed')

    db.close()
  })
})
