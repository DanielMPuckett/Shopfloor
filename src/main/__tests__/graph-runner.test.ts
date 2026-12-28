import { defined } from '../../shared/testing/defined'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { getDatabase } from '../db/database'
import type Database from 'better-sqlite3'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import type { GraphNode, Edge, EntryPoint, HandoffStep, ShopfloorConfig } from '../../shared/pipeline-types'
import { getRuleOverridesForRun } from '../pipeline/rule-override-service'
import { providerRegistry } from '../providers/registry'

const { mockCleanup, mockSpawn } = vi.hoisted(() => ({
  mockCleanup: vi.fn().mockResolvedValue(undefined),
  mockSpawn: vi.fn()
}))

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))

vi.mock('../worktree/manager', () => ({
  createWorktree: vi.fn().mockResolvedValue({
    session: { id: 'ws1', path: '/tmp/wt' },
    path: '/tmp/wt',
    branch: 'shopfloor/run-abc',
    cleanup: mockCleanup
  })
}))

vi.mock('../providers/registry', () => ({
  providerRegistry: { get: vi.fn(() => ({ name: 'ollama', execute: vi.fn() })) }
}))

vi.mock('child_process', () => ({
  spawn: (...args: unknown[]) => mockSpawn(...args),
  execFile: vi.fn()
}))

vi.mock('../output/branch-output', () => ({
  hasChanges: async () => true,
  saveUnfinishedWork: async () => false,
  writeBranchOutput: vi.fn().mockResolvedValue({ mode: 'local', branchName: 'b', branchUrl: null, prUrl: null })
}))

function makeFakeChild(exitCode = 0, delayMs = 0) {
  const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough }
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  const schedule = delayMs > 0 ? (fn: () => void) => setTimeout(fn, delayMs) : setImmediate
  schedule(() => {
    child.stdout.end()
    child.stderr.end()
    schedule(() => child.emit('close', exitCode))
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
function makeMockWin() {
  return { webContents: { send: vi.fn() } }
}

function shellNode(id: string, name: string, command = 'echo hi', opts: Partial<GraphNode> = {}): GraphNode {
  return {
    id,
    name,
    step: { type: 'run-shell', name, command },
    inputPorts: [{ id: 'in', type: 'any', minItems: 1, maxItems: null, allowsMixedTypes: true }],
    outputPorts: [{ id: 'out', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
    rules: [],
    ...opts
  }
}

function makeGraphConfig(nodes: GraphNode[], edges: Edge[], entryPoints: EntryPoint[]) {
  return {
    version: 1 as const,
    project: { name: 'test', max_worktrees: 2, output: { mode: 'local' as const } },
    pipelines: { default: { steps: nodes.map((n) => n.step), nodes, edges, entryPoints } },
    gates: {},
    environment: { ports: [] },
    improvement_loop: { dimensions: [], triggers: { manual: true } }
  }
}

import { executePipeline, resolveGate, requestManualTakeover, getPendingRuleOverride, submitRun } from '../pipeline/runner'
import { setRunLimit, getFileTouchesForRun, recordFileTouch } from '../pipeline/run-concurrency-service'
import { parseShopfloorYaml } from '../yaml/parser'

async function waitForChannel(
  win: ReturnType<typeof makeMockWin>,
  channel: string,
  timeoutMs = 4000
): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (win.webContents.send.mock.calls.some(([ch]) => ch === channel)) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for channel ${channel}`)
}

describe('graph runner (M1-03)', () => {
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
    mockSpawn.mockReset().mockImplementation(() => makeFakeChild(0))
  })

  afterEach(() => {
    db.close()
  })

  function stepStartedOrder(): string[] {
    return (win.webContents.send.mock.calls as [string, { stepName: string }][])
      .filter(([ch]) => ch === IPC_CHANNELS.RUN_STEP_STARTED)
      .map(([, payload]) => payload.stepName)
  }

  it('runs a parallel branch and its join node only once both inbound edges have delivered', async () => {
    const a = shellNode('a', 'a')
    const b = shellNode('b', 'b')
    const c = shellNode('c', 'c')
    const join = shellNode('join', 'join', 'echo join', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 2, maxItems: null, allowsMixedTypes: true }]
    })
    const edges: Edge[] = [
      { id: 'e-ab', sourceNodeId: 'a', sourcePortId: 'out', targetNodeId: 'b', targetPortId: 'in' },
      { id: 'e-ac', sourceNodeId: 'a', sourcePortId: 'out', targetNodeId: 'c', targetPortId: 'in' },
      { id: 'e-bj', sourceNodeId: 'b', sourcePortId: 'out', targetNodeId: 'join', targetPortId: 'in' },
      { id: 'e-cj', sourceNodeId: 'c', sourcePortId: 'out', targetNodeId: 'join', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'a' }]
    const aStart = { ...a, inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }] }

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([aStart, b, c, join], edges, entryPoints),
      pipelineName: 'default'
    })

    const started = stepStartedOrder()
    expect(started).toEqual(expect.arrayContaining(['a', 'b', 'c', 'join']))
    expect(started.filter((s) => s === 'join')).toHaveLength(1)

    // join must start only once both b and c have already completed — find
    // the global call index of each event and compare them directly.
    const allCalls = win.webContents.send.mock.calls as [string, { stepName: string }][]
    const globalIndexOf = (channel: string, stepName: string): number =>
      allCalls.findIndex(([ch, payload]) => ch === channel && payload.stepName === stepName)

    const joinStartedAt = globalIndexOf(IPC_CHANNELS.RUN_STEP_STARTED, 'join')
    const bCompletedAt = globalIndexOf(IPC_CHANNELS.RUN_STEP_COMPLETED, 'b')
    const cCompletedAt = globalIndexOf(IPC_CHANNELS.RUN_STEP_COMPLETED, 'c')

    expect(joinStartedAt).toBeGreaterThan(bCompletedAt)
    expect(joinStartedAt).toBeGreaterThan(cCompletedAt)

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('a node needing data from two nodes back never runs without an explicit pass-through edge', async () => {
    // a -> b -> c, but c also declares a second required port fed by nothing
    // (no edge from a reaches c directly) — c must never start.
    const a = shellNode('a', 'a', 'echo a', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const b = shellNode('b', 'b')
    const c = shellNode('c', 'c', 'echo c', {
      inputPorts: [
        { id: 'in', type: 'any', minItems: 1, maxItems: null, allowsMixedTypes: true },
        { id: 'from-a', type: 'any', minItems: 1, maxItems: null, allowsMixedTypes: true }
      ]
    })
    const edges: Edge[] = [
      { id: 'e-ab', sourceNodeId: 'a', sourcePortId: 'out', targetNodeId: 'b', targetPortId: 'in' },
      { id: 'e-bc', sourceNodeId: 'b', sourcePortId: 'out', targetNodeId: 'c', targetPortId: 'in' }
      // deliberately no edge feeding c's "from-a" port
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'a' }]

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([a, b, c], edges, entryPoints),
      pipelineName: 'default'
    })

    const started = stepStartedOrder()
    expect(started).toEqual(expect.arrayContaining(['a', 'b']))
    expect(started).not.toContain('c')

    // The run still completes successfully — c is simply never reachable,
    // not a hang or a failure.
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('adding the explicit pass-through edge lets the two-steps-back node run', async () => {
    const a = shellNode('a', 'a', 'echo a', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const b = shellNode('b', 'b')
    const c = shellNode('c', 'c', 'echo c', {
      inputPorts: [
        { id: 'in', type: 'any', minItems: 1, maxItems: null, allowsMixedTypes: true },
        { id: 'from-a', type: 'any', minItems: 1, maxItems: null, allowsMixedTypes: true }
      ]
    })
    const edges: Edge[] = [
      { id: 'e-ab', sourceNodeId: 'a', sourcePortId: 'out', targetNodeId: 'b', targetPortId: 'in' },
      { id: 'e-bc', sourceNodeId: 'b', sourcePortId: 'out', targetNodeId: 'c', targetPortId: 'in' },
      // explicit pass-through: a's output also feeds c's second port directly
      { id: 'e-ac', sourceNodeId: 'a', sourcePortId: 'out', targetNodeId: 'c', targetPortId: 'from-a' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'a' }]

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([a, b, c], edges, entryPoints),
      pipelineName: 'default'
    })

    expect(stepStartedOrder()).toEqual(expect.arrayContaining(['a', 'b', 'c']))
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('a node with one mixed-type port runs once all items (from separate edges) are delivered', async () => {
    const a = shellNode('a', 'a', 'echo a', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      outputPorts: [{ id: 'out', type: 'text', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const screenshot = shellNode('shot', 'shot', 'echo shot', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      outputPorts: [{ id: 'out', type: 'image', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const reviewer = shellNode('reviewer', 'reviewer', 'echo reviewer', {
      inputPorts: [{ id: 'bundle', type: 'any', minItems: 2, maxItems: null, allowsMixedTypes: true }]
    })
    const edges: Edge[] = [
      { id: 'e1', sourceNodeId: 'a', sourcePortId: 'out', targetNodeId: 'reviewer', targetPortId: 'bundle' },
      { id: 'e2', sourceNodeId: 'shot', sourcePortId: 'out', targetNodeId: 'reviewer', targetPortId: 'bundle' }
    ]
    const entryPoints: EntryPoint[] = [
      { id: 'entry-a', kind: 'manual', targetNodeId: 'a' },
      { id: 'entry-shot', kind: 'manual', targetNodeId: 'shot' }
    ]

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([a, screenshot, reviewer], edges, entryPoints),
      pipelineName: 'default'
    })

    expect(stepStartedOrder()).toEqual(expect.arrayContaining(['a', 'shot', 'reviewer']))
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })
})

describe('graph runner rules (M1-04)', () => {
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
  })

  afterEach(() => {
    db.close()
  })

  function startedNames(): string[] {
    return (win.webContents.send.mock.calls as [string, { stepName: string }][])
      .filter(([ch]) => ch === IPC_CHANNELS.RUN_STEP_STARTED)
      .map(([, p]) => p.stepName)
  }

  it('a loop rule retries up to its mandatory iteration limit, then stops (success case)', async () => {
    let calls = 0
    mockSpawn.mockImplementation(() => makeFakeChild(++calls <= 2 ? 1 : 0)) // fails twice, then succeeds

    const retry = shellNode('retry', 'retry', 'echo retry', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [
        {
          id: 'loop-1',
          kind: 'loop',
          tier: 'overridable',
          governanceScope: 'both',
          condition: { source: 'check' },
          loopBackEdgeId: 'e-loop',
          maxIterations: 3
        }
      ]
    })
    const after = shellNode('after', 'after', 'echo after')
    const edges: Edge[] = [
      { id: 'e-loop', sourceNodeId: 'retry', sourcePortId: 'out', targetNodeId: 'retry', targetPortId: 'in' },
      { id: 'e-done', sourceNodeId: 'retry', sourcePortId: 'out', targetNodeId: 'after', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'retry' }]

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([retry, after], edges, entryPoints),
      pipelineName: 'default'
    })

    const started = startedNames()
    expect(started.filter((s) => s === 'retry')).toHaveLength(3) // 2 failing attempts + 1 success
    expect(started).toContain('after')

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('exhausting the loop limit on a real recorded failure fails the run rather than continuing silently', async () => {
    mockSpawn.mockImplementation(() => makeFakeChild(1)) // always fails

    const retry = shellNode('retry', 'retry', 'echo retry', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [
        {
          id: 'loop-1',
          kind: 'loop',
          tier: 'overridable',
          governanceScope: 'both',
          condition: { source: 'check' },
          loopBackEdgeId: 'e-loop',
          maxIterations: 2
        }
      ]
    })
    const edges: Edge[] = [
      { id: 'e-loop', sourceNodeId: 'retry', sourcePortId: 'out', targetNodeId: 'retry', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'retry' }]

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([retry], edges, entryPoints),
      pipelineName: 'default'
    })

    // M1-07: exhausting the loop's iteration limit on a real recorded failure
    // now pauses (a 'stuck-retry' stop gate) instead of failing immediately
    // — rejecting it is what makes the run fail, same as before.
    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    resolveGate(runId, 'retry', 'reject')
    await pipelinePromise

    const row = db.prepare('SELECT status, error FROM runs WHERE id = ?').get(runId) as {
      status: string
      error: string | null
    }
    expect(row.status).toBe('failed')
  })

  it('a fallback edge fires on a recorded run failure', async () => {
    // Only the risky step's own command fails — the fallback target must
    // still be free to succeed.
    mockSpawn.mockImplementation((command: string) => makeFakeChild(command.includes('risky') ? 1 : 0))

    const risky = shellNode('risky', 'risky', 'echo risky', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [
        {
          id: 'fallback-1',
          kind: 'fallback',
          tier: 'overridable',
          governanceScope: 'both',
          fallbackEdgeId: 'e-fallback'
        }
      ]
    })
    const recover = shellNode('recover', 'recover', 'true')
    const edges: Edge[] = [
      { id: 'e-fallback', sourceNodeId: 'risky', sourcePortId: 'out', targetNodeId: 'recover', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'risky' }]

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([risky, recover], edges, entryPoints),
      pipelineName: 'default'
    })

    // M1-06: an 'overridable' rule's recorded failure now pauses (a
    // 'rule-override' stop gate) instead of taking the fallback edge
    // immediately — rejecting the bypass is what takes it, same as before.
    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    resolveGate(runId, 'risky', 'reject')
    await pipelinePromise

    const started = startedNames()
    expect(started).toEqual(['risky', 'recover'])
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('a fallback edge never fires on a mere success (no agent claim of failure to react to)', async () => {
    mockSpawn.mockImplementation(() => makeFakeChild(0)) // always succeeds

    const safe = shellNode('safe', 'safe', 'echo safe', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [
        {
          id: 'fallback-1',
          kind: 'fallback',
          tier: 'overridable',
          governanceScope: 'both',
          fallbackEdgeId: 'e-fallback'
        }
      ]
    })
    const normal = shellNode('normal', 'normal', 'echo normal')
    const recover = shellNode('recover', 'recover', 'true')
    const edges: Edge[] = [
      { id: 'e-normal', sourceNodeId: 'safe', sourcePortId: 'out', targetNodeId: 'normal', targetPortId: 'in' },
      { id: 'e-fallback', sourceNodeId: 'safe', sourcePortId: 'out', targetNodeId: 'recover', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'safe' }]

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([safe, normal, recover], edges, entryPoints),
      pipelineName: 'default'
    })

    const started = startedNames()
    expect(started).toContain('normal')
    expect(started).not.toContain('recover')
  })
})

describe('rule tier enforcement (M1-06)', () => {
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
    mockSpawn.mockReset().mockImplementation(() => makeFakeChild(1)) // always fails
  })

  afterEach(() => {
    db.close()
  })

  it('a locked rule cannot be bypassed through the function the IPC handler delegates to', async () => {
    const risky = shellNode('risky', 'risky', 'echo risky', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [
        { id: 'fallback-locked', kind: 'fallback', tier: 'locked', governanceScope: 'both', fallbackEdgeId: 'e-fallback' }
      ]
    })
    const recover = shellNode('recover', 'recover', 'true')
    const edges: Edge[] = [
      { id: 'e-fallback', sourceNodeId: 'risky', sourcePortId: 'out', targetNodeId: 'recover', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'risky' }]

    // A locked rule's failure never pauses — it goes straight to the
    // fallback edge, same as before M1-06. No gate is ever pending for it.
    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([risky, recover], edges, entryPoints),
      pipelineName: 'default'
    })

    expect(startedNamesFor(win)).toEqual(['risky', 'recover'])
    expect(getPendingRuleOverride(runId, 'risky')).toBeUndefined()

    // Directly attempt the bypass via the same function the `run:resolve-gate`
    // / `run:resolve-gate` IPC handlers call — not just a UI affordance.
    const bypassed = resolveGate(runId, 'risky', 'approve', { reason: 'I know what I am doing' })
    expect(bypassed).toBe(false)
    expect(getRuleOverridesForRun(db, runId)).toHaveLength(0)
  })

  it('an overridable rule pauses and can only be bypassed with a non-empty reason, which is persisted', async () => {
    const risky = shellNode('risky', 'risky', 'echo risky', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [
        {
          id: 'fallback-overridable',
          kind: 'fallback',
          tier: 'overridable',
          governanceScope: 'both',
          fallbackEdgeId: 'e-fallback'
        }
      ]
    })
    const recover = shellNode('recover', 'recover', 'true')
    const edges: Edge[] = [
      { id: 'e-fallback', sourceNodeId: 'risky', sourcePortId: 'out', targetNodeId: 'recover', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'risky' }]

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([risky, recover], edges, entryPoints),
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)

    // Empty reason is refused — the rule stays paused.
    expect(resolveGate(runId, 'risky', 'approve', { reason: '' })).toBe(false)
    expect(resolveGate(runId, 'risky', 'approve', {})).toBe(false)

    // A non-empty reason is accepted, bypasses the fallback, and is persisted.
    expect(resolveGate(runId, 'risky', 'approve', { reason: 'Known flaky check, safe to proceed' })).toBe(true)
    await pipelinePromise

    expect(startedNamesFor(win)).toEqual(['risky'])
    const overrides = getRuleOverridesForRun(db, runId)
    expect(overrides).toHaveLength(1)
    expect(overrides[0]).toMatchObject({
      runId,
      nodeId: 'risky',
      ruleId: 'fallback-overridable',
      reason: 'Known flaky check, safe to proceed'
    })

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it("a recommended rule's failure never blocks — only a warning is emitted", async () => {
    // Only 'risky' fails — 'normal' (the default forward edge it continues
    // to) must still be free to succeed.
    mockSpawn.mockImplementation((command: string) => makeFakeChild(command.includes('risky') ? 1 : 0))

    const risky = shellNode('risky', 'risky', 'echo risky', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [
        {
          id: 'fallback-recommended',
          kind: 'fallback',
          tier: 'recommended',
          governanceScope: 'both',
          fallbackEdgeId: 'e-fallback'
        }
      ]
    })
    const normal = shellNode('normal', 'normal', 'echo normal')
    const recover = shellNode('recover', 'recover', 'true')
    const edges: Edge[] = [
      { id: 'e-normal', sourceNodeId: 'risky', sourcePortId: 'out', targetNodeId: 'normal', targetPortId: 'in' },
      { id: 'e-fallback', sourceNodeId: 'risky', sourcePortId: 'out', targetNodeId: 'recover', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'risky' }]

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([risky, normal, recover], edges, entryPoints),
      pipelineName: 'default'
    })

    // Never paused, never took the fallback edge — only the default edge.
    expect(startedNamesFor(win)).toEqual(['risky', 'normal'])
    const gatePending = win.webContents.send.mock.calls.some(([ch]) => ch === IPC_CHANNELS.RUN_GATE_PENDING)
    expect(gatePending).toBe(false)

    const notified = win.webContents.send.mock.calls.some(
      ([ch]) => ch === IPC_CHANNELS.IMPROVEMENT_NOTIFICATION_CREATED
    )
    expect(notified).toBe(true)

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })
})

describe('generalized stop gates (M1-07)', () => {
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
    mockSpawn.mockReset().mockImplementation(() => makeFakeChild(0))
  })

  afterEach(() => {
    db.close()
  })

  it('a judgment-call rule pauses through the same gate as human-gate', async () => {
    const review = shellNode('review', 'review', 'echo review', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [{ id: 'jc-1', kind: 'judgment-call', tier: 'overridable', governanceScope: 'both' }]
    })
    const after = shellNode('after', 'after')
    const edges: Edge[] = [
      { id: 'e-done', sourceNodeId: 'review', sourcePortId: 'out', targetNodeId: 'after', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'review' }]

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([review, after], edges, entryPoints),
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    const gateCall = win.webContents.send.mock.calls.find(([ch]) => ch === IPC_CHANNELS.RUN_GATE_PENDING)
    expect(gateCall?.[1]).toMatchObject({ runId, stepName: 'review', kind: 'judgment-call', ruleId: 'jc-1' })

    expect(resolveGate(runId, 'review', 'approve')).toBe(true)
    await pipelinePromise

    expect(startedNamesFor(win)).toEqual(['review', 'after'])
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('a risky-action-flagged node always pauses before it runs', async () => {
    const dangerous = shellNode('dangerous', 'dangerous', 'echo dangerous', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      riskyAction: true
    })
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'dangerous' }]

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([dangerous], [], entryPoints),
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    const gateCall = win.webContents.send.mock.calls.find(([ch]) => ch === IPC_CHANNELS.RUN_GATE_PENDING)
    expect(gateCall?.[1]).toMatchObject({ kind: 'risky-action', nodeId: 'dangerous' })
    expect(startedNamesFor(win)).toEqual([]) // hasn't run yet — paused *before* execution

    expect(resolveGate(runId, 'dangerous', 'approve')).toBe(true)
    await pipelinePromise

    expect(startedNamesFor(win)).toEqual(['dangerous'])
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('a node pauses once the run has used up its budgetLimitTokens', async () => {
    // Seed the run's recorded token usage (the same wave_steps data
    // `getWaveSummary`/the power-telemetry system already tracks per run)
    // *before* the run starts, so the budget check reads real data rather
    // than a hardcoded number, with no race against the node's own execution.
    db.prepare(
      `INSERT INTO wave_steps (id, run_id, step_name, step_type, status, input_tokens, output_tokens)
       VALUES (?, ?, 'earlier-step', 'invoke-model', 'complete', 20, 0)`
    ).run(crypto.randomUUID(), runId)

    const costly = shellNode('costly', 'costly', 'echo costly', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      budgetLimitTokens: 10
    })
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'costly' }]

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([costly], [], entryPoints),
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    const gateCall = win.webContents.send.mock.calls.find(([ch]) => ch === IPC_CHANNELS.RUN_GATE_PENDING)
    expect(gateCall?.[1]).toMatchObject({ kind: 'budget-exceeded', nodeId: 'costly', budgetLimit: 10, budgetUsed: 20 })
    expect(startedNamesFor(win)).toEqual([]) // paused before it ran at all

    expect(resolveGate(runId, 'costly', 'approve')).toBe(true)
    await pipelinePromise

    expect(startedNamesFor(win)).toEqual(['costly'])
  })

  it('a stuck/retry-loop condition (iteration limit hit on a real failure) pauses rather than failing outright', async () => {
    // Only 'retry' fails — 'after' (reached once the stuck-retry gate is
    // approved) must still be free to succeed.
    mockSpawn.mockImplementation((command: string) => makeFakeChild(command.includes('retry') ? 1 : 0))

    const retry = shellNode('retry', 'retry', 'echo retry', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [
        {
          id: 'loop-1',
          kind: 'loop',
          tier: 'overridable',
          governanceScope: 'both',
          condition: { source: 'check' },
          loopBackEdgeId: 'e-loop',
          maxIterations: 2
        }
      ]
    })
    const after = shellNode('after', 'after')
    const edges: Edge[] = [
      { id: 'e-loop', sourceNodeId: 'retry', sourcePortId: 'out', targetNodeId: 'retry', targetPortId: 'in' },
      { id: 'e-done', sourceNodeId: 'retry', sourcePortId: 'out', targetNodeId: 'after', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'retry' }]

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([retry, after], edges, entryPoints),
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    const gateCall = win.webContents.send.mock.calls.find(([ch]) => ch === IPC_CHANNELS.RUN_GATE_PENDING)
    expect(gateCall?.[1]).toMatchObject({ kind: 'stuck-retry', nodeId: 'retry' })

    // Approving a stuck-retry gate lets the run continue past the failure.
    expect(resolveGate(runId, 'retry', 'approve')).toBe(true)
    await pipelinePromise

    expect(startedNamesFor(win)).toContain('after')
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('manual takeover pauses an arbitrary node not marked as a gate, and can resume it normally', async () => {
    const plain = shellNode('plain', 'plain', 'echo plain', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'plain' }]

    requestManualTakeover(runId, 'plain')

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([plain], [], entryPoints),
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    const gateCall = win.webContents.send.mock.calls.find(([ch]) => ch === IPC_CHANNELS.RUN_GATE_PENDING)
    expect(gateCall?.[1]).toMatchObject({ kind: 'manual-takeover', nodeId: 'plain' })
    expect(startedNamesFor(win)).toEqual([]) // paused before it ran at all

    resolveGate(runId, 'plain', 'approve')
    await pipelinePromise

    expect(startedNamesFor(win)).toEqual(['plain'])
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('manual takeover can redirect a node to skip execution and forward through a chosen edge', async () => {
    const plain = shellNode('plain', 'plain', 'echo plain', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const skipped = shellNode('skipped', 'skipped', 'echo skipped')
    const other = shellNode('other', 'other', 'echo other')
    const edges: Edge[] = [
      { id: 'e-normal', sourceNodeId: 'plain', sourcePortId: 'out', targetNodeId: 'skipped', targetPortId: 'in' },
      { id: 'e-redirect', sourceNodeId: 'plain', sourcePortId: 'out', targetNodeId: 'other', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'plain' }]

    requestManualTakeover(runId, 'plain')

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([plain, skipped, other], edges, entryPoints),
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    resolveGate(runId, 'plain', 'reject', { redirectEdgeId: 'e-redirect' })
    await pipelinePromise

    // 'plain' itself never ran (redirect skipped it); only 'other' did.
    expect(startedNamesFor(win)).toEqual(['other'])
  })
})

describe('human-produced work capture & governanceScope enforcement (M3-03b)', () => {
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
    mockSpawn.mockReset().mockImplementation(() => makeFakeChild(0))
  })

  afterEach(() => {
    db.close()
  })

  function gatePendingCalls(kind: string) {
    return win.webContents.send.mock.calls.filter(
      ([ch, payload]) => ch === IPC_CHANNELS.RUN_GATE_PENDING && (payload as { kind?: string }).kind === kind
    )
  }

  async function waitForGateKind(kind: string, timeoutMs = 4000): Promise<void> {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      if (gatePendingCalls(kind).length > 0) return
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error(`Timed out waiting for a '${kind}' RUN_GATE_PENDING`)
  }

  it("manual takeover's 'human-resolved' resolution skips the node's own execution and records a human-produced result (default: passed)", async () => {
    const plain = shellNode('plain', 'plain', 'echo plain', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const after = shellNode('after', 'after')
    const edges: Edge[] = [
      { id: 'e-after', sourceNodeId: 'plain', sourcePortId: 'out', targetNodeId: 'after', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'plain' }]

    requestManualTakeover(runId, 'plain')

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([plain, after], edges, entryPoints),
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    expect(resolveGate(runId, 'plain', 'human-resolved')).toBe(true)
    await pipelinePromise

    // 'plain' itself never actually ran (same as reject+redirect's skip),
    // but forwarding still proceeds normally to 'after' via the node's
    // default edge — a real recorded result, not a forced redirect.
    expect(startedNamesFor(win)).toEqual(['after'])
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it("'human-resolved' with humanResolvedPassed: false records a failing check result a 'both'-scoped fallback rule can act on", async () => {
    const plain = shellNode('plain', 'plain', 'echo plain', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [{ id: 'fb-1', kind: 'fallback', tier: 'locked', governanceScope: 'both', fallbackEdgeId: 'e-fallback' }]
    })
    const normal = shellNode('normal', 'normal')
    const recover = shellNode('recover', 'recover')
    const edges: Edge[] = [
      { id: 'e-normal', sourceNodeId: 'plain', sourcePortId: 'out', targetNodeId: 'normal', targetPortId: 'in' },
      { id: 'e-fallback', sourceNodeId: 'plain', sourcePortId: 'out', targetNodeId: 'recover', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'plain' }]

    requestManualTakeover(runId, 'plain')

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([plain, normal, recover], edges, entryPoints),
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    expect(resolveGate(runId, 'plain', 'human-resolved', { humanResolvedPassed: false })).toBe(true)
    await pipelinePromise

    // The 'both'-scoped fallback rule saw a real recorded failure (the
    // developer's own stated outcome) and took its fallback edge, not the
    // default one.
    expect(startedNamesFor(win)).toEqual(['recover'])
  })

  it("a governanceScope: 'agent' rule still pauses for a normal agent-run node", async () => {
    const n = shellNode('n', 'n', 'echo n', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [{ id: 'jc-agent', kind: 'judgment-call', tier: 'overridable', governanceScope: 'agent' }]
    })
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'n' }]

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([n], [], entryPoints),
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    expect(gatePendingCalls('judgment-call')).toHaveLength(1)
    expect(resolveGate(runId, 'n', 'approve')).toBe(true)
    await pipelinePromise

    expect(startedNamesFor(win)).toEqual(['n'])
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it("a governanceScope: 'agent' rule is skipped for a manual-takeover node resolved 'human-resolved'", async () => {
    const n = shellNode('n', 'n', 'echo n', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [{ id: 'jc-agent', kind: 'judgment-call', tier: 'overridable', governanceScope: 'agent' }]
    })
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'n' }]

    requestManualTakeover(runId, 'n')

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([n], [], entryPoints),
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    expect(resolveGate(runId, 'n', 'human-resolved')).toBe(true)
    await pipelinePromise

    // The agent-only judgment-call rule never pauses for this human-produced
    // result — only the one manual-takeover gate fires, never a second
    // judgment-call gate.
    expect(gatePendingCalls('judgment-call')).toHaveLength(0)
    expect(startedNamesFor(win)).toEqual([]) // 'n' itself never ran
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it("a governanceScope: 'human' rule is skipped for a normal agent-run node", async () => {
    const n = shellNode('n', 'n', 'echo n', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [{ id: 'jc-human', kind: 'judgment-call', tier: 'overridable', governanceScope: 'human' }]
    })
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'n' }]

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([n], [], entryPoints),
      pipelineName: 'default'
    })

    // No pause at all — the human-only rule never applies to this
    // agent-produced result, and there's nothing else to gate on.
    expect(gatePendingCalls('judgment-call')).toHaveLength(0)
    expect(startedNamesFor(win)).toEqual(['n'])
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it("a governanceScope: 'human' rule applies to a manual-takeover node resolved 'human-resolved'", async () => {
    const n = shellNode('n', 'n', 'echo n', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [{ id: 'jc-human', kind: 'judgment-call', tier: 'overridable', governanceScope: 'human' }]
    })
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'n' }]

    requestManualTakeover(runId, 'n')

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: makeGraphConfig([n], [], entryPoints),
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    expect(resolveGate(runId, 'n', 'human-resolved')).toBe(true)

    // Now a second gate — the human-only judgment-call rule, which only
    // applies to this human-produced result — must pause the run.
    await waitForGateKind('judgment-call')
    expect(gatePendingCalls('judgment-call')).toHaveLength(1)
    expect(resolveGate(runId, 'n', 'approve')).toBe(true)
    await pipelinePromise

    expect(startedNamesFor(win)).toEqual([]) // 'n' itself never ran (human-resolved skip)
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })
})

describe('named entry points (M1-08)', () => {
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
    mockSpawn.mockReset().mockImplementation(() => makeFakeChild(0))
  })

  afterEach(() => {
    db.close()
  })

  it('the same graph starts from a different node depending on which entry point kind was named', async () => {
    const a = shellNode('a', 'a', 'echo a', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const b = shellNode('b', 'b', 'echo b', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const entryPoints: EntryPoint[] = [
      { id: 'entry-manual', kind: 'manual', targetNodeId: 'a' },
      { id: 'entry-pipeline', kind: 'pipeline', targetNodeId: 'b' }
    ]
    const config = makeGraphConfig([a, b], [], entryPoints)

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config,
      pipelineName: 'default',
      entryPointId: 'entry-manual'
    })
    expect(startedNamesFor(win)).toEqual(['a'])

    const runId2 = crypto.randomUUID()
    seedRun(db, runId2, taskId)
    const win2 = makeMockWin()
    await executePipeline({
      db,
      globalDb: db,
      win: win2 as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId: runId2,
      config,
      pipelineName: 'default',
      entryPointId: 'entry-pipeline'
    })
    expect(startedNamesFor(win2)).toEqual(['b'])
  })
})

describe('cross-pipeline/cross-project handoff (M1-08)', () => {
  let db: Database.Database
  let projectId: string
  let taskId: string
  let runId: string
  let win: ReturnType<typeof makeMockWin>
  let projectPath: string

  beforeEach(() => {
    projectId = crypto.randomUUID()
    taskId = crypto.randomUUID()
    runId = crypto.randomUUID()
    db = getDatabase(':memory:')
    projectPath = mkdtempSync(join(tmpdir(), 'shopfloor-handoff-'))
    seedProject(db, projectId)
    db.prepare('UPDATE projects SET path = ? WHERE id = ?').run(projectPath, projectId)
    seedTask(db, taskId, projectId)
    seedRun(db, runId, taskId)
    win = makeMockWin()
    mockCleanup.mockReset().mockResolvedValue(undefined)
    mockSpawn.mockReset().mockImplementation(() => makeFakeChild(0))
  })

  afterEach(() => {
    db.close()
  })

  /** The sender doesn't wait for the run it starts, but that run must end before `db` is closed. */
  async function waitForHandedOffRun(): Promise<void> {
    await vi.waitFor(() => {
      const ended = (win.webContents.send.mock.calls as [string, { runId?: string }][]).some(
        ([ch, payload]) =>
          (ch === IPC_CHANNELS.RUN_COMPLETED || ch === IPC_CHANNELS.RUN_FAILED) && payload.runId !== runId
      )
      expect(ended).toBe(true)
    }, 5000)
  }

  function writeTargetYaml(path: string, stepName: string): void {
    writeFileSync(
      join(path, 'shopfloor.yaml'),
      `
version: 1
project:
  name: handoff-target
pipelines:
  default:
    steps:
      - type: run-shell
        name: ${stepName}
        command: echo ${stepName}
gates: {}
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers:
    manual: true
`.trim()
    )
  }

  it('a same-project handoff starts the target pipeline as its own fresh run, and continues automatically with no humanStop', async () => {
    writeTargetYaml(projectPath, 'received')

    const handoff: HandoffStep = {
      type: 'handoff',
      name: 'hand-off',
      targetPipelineName: 'default'
    }
    const handoffNode = shellNode('handoff', 'hand-off', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      step: handoff
    })

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath,
      taskId,
      runId,
      config: makeGraphConfig([handoffNode], [], [{ id: 'entry', kind: 'manual', targetNodeId: 'handoff' }]),
      pipelineName: 'default'
    })

    // The sender's own run completes without waiting on the receiving run.
    const senderRow = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(senderRow.status).toBe('success')

    await waitForHandedOffRun()

    const receivedRun = db
      .prepare(`SELECT id, status FROM runs WHERE id != ? AND status = 'success'`)
      .get(runId) as { id: string; status: string } | undefined
    expect(receivedRun).toBeDefined()
  })

  it('a handoff with humanStop pauses before the second pipeline starts', async () => {
    writeTargetYaml(projectPath, 'received')

    const handoff: HandoffStep = {
      type: 'handoff',
      name: 'hand-off',
      targetPipelineName: 'default',
      humanStop: true
    }
    const handoffNode = shellNode('handoff', 'hand-off', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      step: handoff
    })

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath,
      taskId,
      runId,
      config: makeGraphConfig([handoffNode], [], [{ id: 'entry', kind: 'manual', targetNodeId: 'handoff' }]),
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    const gateCall = win.webContents.send.mock.calls.find(([ch]) => ch === IPC_CHANNELS.RUN_GATE_PENDING)
    expect(gateCall?.[1]).toMatchObject({ kind: 'handoff-stop' })

    // Before resolving, the receiving run must not exist yet.
    const beforeResolve = db.prepare(`SELECT COUNT(*) as c FROM runs WHERE id != ?`).get(runId) as { c: number }
    expect(beforeResolve.c).toBe(0)

    resolveGate(runId, 'hand-off', 'approve')
    await pipelinePromise

    await waitForHandedOffRun()
    const afterResolve = db.prepare(`SELECT COUNT(*) as c FROM runs WHERE id != ?`).get(runId) as { c: number }
    expect(afterResolve.c).toBe(1)
  })

  function writeTargetYamlWithLockedRule(path: string, stepName: string, recoverName: string): void {
    writeFileSync(
      join(path, 'shopfloor.yaml'),
      `
version: 1
project:
  name: handoff-target
pipelines:
  default:
    nodes:
      - id: n1
        name: ${stepName}
        step:
          type: run-shell
          name: ${stepName}
          command: echo ${stepName}
        inputPorts:
          - id: in
            type: any
            minItems: 0
            maxItems: null
            allowsMixedTypes: true
        outputPorts:
          - id: out
            type: any
            minItems: 0
            maxItems: null
            allowsMixedTypes: true
        rules:
          - id: target-locked
            kind: fallback
            tier: locked
            governanceScope: both
            fallbackEdgeId: e-fallback
      - id: n2
        name: ${recoverName}
        step:
          type: run-shell
          name: ${recoverName}
          command: echo ${recoverName}
        inputPorts:
          - id: in
            type: any
            minItems: 0
            maxItems: null
            allowsMixedTypes: true
        outputPorts:
          - id: out
            type: any
            minItems: 0
            maxItems: null
            allowsMixedTypes: true
        rules: []
    edges:
      - id: e-fallback
        sourceNodeId: n1
        sourcePortId: out
        targetNodeId: n2
        targetPortId: in
    entryPoints: []
gates: {}
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers:
    manual: true
`.trim()
    )
  }

  it("a rule unique to the receiving project is actually enforced on the handed-off run", async () => {
    // The *target* pipeline's own shopfloor.yaml carries a locked fallback
    // rule on its step that the sender's in-memory config has no knowledge
    // of at all (the sender's node here carries zero rules). This proves
    // the positive direction of M1-08's acceptance criterion: a rule unique
    // to the receiving project is actually enforced on the handed-off run,
    // not just that the sender's rule fails to leak across (already covered
    // by the test above).
    writeTargetYamlWithLockedRule(projectPath, 'received', 'recover')

    // Only the target's 'received' step fails, so it must take its locked
    // fallback path with no gate ever pending for it; the recovery step
    // succeeds so the handed-off run still completes.
    mockSpawn.mockReset().mockImplementation((command: string) => makeFakeChild(command.includes('received') ? 1 : 0))

    const handoff: HandoffStep = { type: 'handoff', name: 'hand-off', targetPipelineName: 'default' }
    const handoffNode = shellNode('handoff', 'hand-off', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      step: handoff
      // No rules on the sender's node at all — the locked rule enforced
      // below can only have come from the target's own YAML.
    })

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath,
      taskId,
      runId,
      config: makeGraphConfig([handoffNode], [], [{ id: 'entry', kind: 'manual', targetNodeId: 'handoff' }]),
      pipelineName: 'default'
    })

    await waitForHandedOffRun()

    // The handed-off run completed (via the fallback path), not stuck or failed.
    const receivedRun = db
      .prepare(`SELECT id, status FROM runs WHERE id != ? AND status = 'success'`)
      .get(runId) as { id: string; status: string } | undefined
    expect(receivedRun).toBeDefined()

    // The locked rule never paused for a gate, and a direct bypass attempt
    // against the handed-off run (the same function the IPC handlers
    // delegate to) is refused — proving the target's own rule, not the
    // sender's, actually governed this run.
    expect(getPendingRuleOverride(defined(receivedRun).id, 'received')).toBeUndefined()
    const bypassed = resolveGate(defined(receivedRun).id, 'received', 'approve', { reason: 'I know what I am doing' })
    expect(bypassed).toBe(false)
    expect(getRuleOverridesForRun(db, defined(receivedRun).id)).toHaveLength(0)
  })

  it("the receiving project's own rules govern the handed-off run, not the sender's", async () => {
    // The sender's in-memory config has a locked fallback rule on its only
    // node; the receiving project's real shopfloor.yaml on disk has no such
    // rule at all for its own 'received' step — proving the target run is
    // governed by its own (freshly parsed) rules, not whatever the sender's
    // in-memory `ctx.config` happened to carry.
    writeTargetYaml(projectPath, 'received')

    const handoff: HandoffStep = { type: 'handoff', name: 'hand-off', targetPipelineName: 'default' }
    const handoffNode = shellNode('handoff', 'hand-off', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      step: handoff,
      rules: [{ id: 'sender-locked', kind: 'fallback', tier: 'locked', governanceScope: 'both', fallbackEdgeId: 'nowhere' }]
    })

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath,
      taskId,
      runId,
      config: makeGraphConfig([handoffNode], [], [{ id: 'entry', kind: 'manual', targetNodeId: 'handoff' }]),
      pipelineName: 'default'
    })

    await waitForHandedOffRun()
    const receivedRun = db
      .prepare(`SELECT id, status FROM runs WHERE id != ? AND status = 'success'`)
      .get(runId) as { id: string; status: string } | undefined
    expect(receivedRun).toBeDefined()
  })
})

describe('per-item node (M2-08)', () => {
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
  })

  afterEach(() => {
    db.close()
  })

  function buildGraph(waitForAll: boolean) {
    const item1 = shellNode('item1', 'item1', 'echo item1', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const item2 = shellNode('item2', 'item2', 'echo item2', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const item3 = shellNode('item3', 'item3', 'echo item3', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const perItem = shellNode('per-item', 'per-item', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 1, maxItems: null, allowsMixedTypes: true }],
      step: { type: 'per-item', name: 'per-item', subPipelineName: 'sub', waitForAll }
    })
    const after = shellNode('after', 'after', 'echo after')
    const edges: Edge[] = [
      { id: 'e1', sourceNodeId: 'item1', sourcePortId: 'out', targetNodeId: 'per-item', targetPortId: 'in' },
      { id: 'e2', sourceNodeId: 'item2', sourcePortId: 'out', targetNodeId: 'per-item', targetPortId: 'in' },
      { id: 'e3', sourceNodeId: 'item3', sourcePortId: 'out', targetNodeId: 'per-item', targetPortId: 'in' },
      { id: 'e-after', sourceNodeId: 'per-item', sourcePortId: 'out', targetNodeId: 'after', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [
      { id: 'e-item1', kind: 'manual', targetNodeId: 'item1' },
      { id: 'e-item2', kind: 'manual', targetNodeId: 'item2' },
      { id: 'e-item3', kind: 'manual', targetNodeId: 'item3' }
    ]
    const config = makeGraphConfig([item1, item2, item3, perItem, after], edges, entryPoints) as ShopfloorConfig
    const subStep = shellNode('sub-step', 'sub-step', 'echo sub-step', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    config.pipelines['sub'] = {
      steps: [subStep.step],
      nodes: [subStep],
      edges: [],
      entryPoints: [{ id: 'sub-entry', kind: 'manual', targetNodeId: 'sub-step' }]
    }
    return config
  }

  it('dispatches its sub-pipeline once per item delivered to its input port, and (waitForAll: true) never forwards until every dispatched run has completed', async () => {
    mockSpawn.mockImplementation((command: string) => makeFakeChild(0, command.includes('sub-step') ? 30 : 0))

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: buildGraph(true),
      pipelineName: 'default'
    })

    const started = startedNamesFor(win)
    // Three items delivered to the per-item node's port -> three dispatched
    // sub-pipeline runs, not one and not a crash.
    expect(started.filter((s) => s === 'sub-step')).toHaveLength(3)
    expect(started).toContain('after')

    const allCalls = win.webContents.send.mock.calls as [string, { stepName: string }][]
    const lastSubStepCompletedAt = allCalls.reduce(
      (max, [ch, payload], i) => (ch === IPC_CHANNELS.RUN_STEP_COMPLETED && payload.stepName === 'sub-step' ? i : max),
      -1
    )
    const afterStartedAt = allCalls.findIndex(
      ([ch, payload]) => ch === IPC_CHANNELS.RUN_STEP_STARTED && payload.stepName === 'after'
    )
    expect(lastSubStepCompletedAt).toBeGreaterThan(-1)
    expect(afterStartedAt).toBeGreaterThan(lastSubStepCompletedAt)

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('(waitForAll: false) forwards immediately after dispatch, without waiting for any dispatched run to finish', async () => {
    mockSpawn.mockImplementation((command: string) => makeFakeChild(0, command.includes('sub-step') ? 30 : 0))

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: buildGraph(false),
      pipelineName: 'default'
    })

    const started = startedNamesFor(win)
    expect(started.filter((s) => s === 'sub-step')).toHaveLength(3)
    expect(started).toContain('after')

    const allCalls = win.webContents.send.mock.calls as [string, { stepName: string }][]
    const firstSubStepCompletedAt = allCalls.findIndex(
      ([ch, payload]) => ch === IPC_CHANNELS.RUN_STEP_COMPLETED && payload.stepName === 'sub-step'
    )
    const afterStartedAt = allCalls.findIndex(
      ([ch, payload]) => ch === IPC_CHANNELS.RUN_STEP_STARTED && payload.stepName === 'after'
    )
    // The chosen (documented) non-waiting semantics: the per-item node
    // forwards before any of its dispatched sub-pipeline runs has completed
    // (they're artificially delayed above specifically so this is observable
    // rather than a race) — either none of them has completed by the time
    // the overall run finishes, or 'after' demonstrably started first.
    expect(afterStartedAt).toBeGreaterThan(-1)
    if (firstSubStepCompletedAt !== -1) {
      expect(afterStartedAt).toBeLessThan(firstSubStepCompletedAt)
    }

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')

    // Let the background dispatched runs finish before the test tears down
    // its db/mocks, so a failure there can't bleed into the next test.
    await new Promise((resolve) => setTimeout(resolve, 60))
  })

  it('(waitForAll: false) a dispatched background run failing never fails the dispatching node or the overall run', async () => {
    mockSpawn.mockImplementation((command: string) =>
      makeFakeChild(command.includes('sub-step') ? 1 : 0, command.includes('sub-step') ? 10 : 0)
    )

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: buildGraph(false),
      pipelineName: 'default'
    })

    expect(startedNamesFor(win)).toContain('after')
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')

    await new Promise((resolve) => setTimeout(resolve, 40))
  })

  it('references to an unknown sub-pipeline fail the node rather than silently doing nothing', async () => {
    mockSpawn.mockImplementation(() => makeFakeChild(0))
    const config = buildGraph(true)
    ;(defined(defined(config.pipelines['default'].nodes).find((n) => n.id === 'per-item')).step as { subPipelineName: string }).subPipelineName =
      'does-not-exist'

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config,
      pipelineName: 'default'
    })

    const row = db.prepare('SELECT status, error FROM runs WHERE id = ?').get(runId) as {
      status: string
      error: string | null
    }
    expect(row.status).toBe('failed')
    expect(row.error).toMatch(/does-not-exist/)
  })
})

describe('planner-driven per-item task order (M2-09)', () => {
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
  })

  afterEach(() => {
    db.close()
    vi.mocked(providerRegistry.get).mockReset()
  })

  /** A fake provider whose `execute()` streams a single 'token' message
   *  carrying the given planner JSON — the same shape a real provider's
   *  structured-JSON-response call already produces for `executeStep` to
   *  accumulate (see runner.ts's `rawOutput`). */
  function mockPlannerProvider(plannerJson: unknown): void {
    vi.mocked(providerRegistry.get).mockReturnValue({
      name: 'ollama',
      execute: () =>
        (async function* () {
          yield { type: 'token' as const, content: JSON.stringify(plannerJson), timestamp: Date.now() }
        })()
    })
  }

  function buildPlannerGraph() {
    const planner = shellNode('planner', 'planner', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      step: { type: 'invoke-model', name: 'planner', model: 'ollama/x', plannerOutput: true }
    })
    const perItem = shellNode('per-item', 'per-item', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 1, maxItems: null, allowsMixedTypes: true }],
      step: { type: 'per-item', name: 'per-item', subPipelineName: 'sub', waitForAll: true, plannerStepName: 'planner' }
    })
    const after = shellNode('after', 'after', 'echo after')
    const edges: Edge[] = [
      { id: 'e-planner', sourceNodeId: 'planner', sourcePortId: 'out', targetNodeId: 'per-item', targetPortId: 'in' },
      { id: 'e-after', sourceNodeId: 'per-item', sourcePortId: 'out', targetNodeId: 'after', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'planner' }]
    const config = makeGraphConfig([planner, perItem, after], edges, entryPoints) as ShopfloorConfig
    const subStep = shellNode('sub-step', 'sub-step', 'echo sub-step', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    config.pipelines['sub'] = {
      steps: [subStep.step],
      nodes: [subStep],
      edges: [],
      entryPoints: [{ id: 'sub-entry', kind: 'manual', targetNodeId: 'sub-step' }]
    }
    return config
  }

  it("a dependent task's per-item run only starts after its dependency's run completes", async () => {
    mockPlannerProvider({
      tasks: [
        { name: 'A', dependsOn: [] },
        { name: 'B', dependsOn: ['A'] }
      ]
    })
    // Delay only the first dispatched sub-step run (task A's) so the ordering
    // is actually observable rather than a race — task B's run must not even
    // be dispatched until task A's finishes, so without ordering enforcement
    // both 'sub-step' starts would land before either completes.
    let subStepCalls = 0
    mockSpawn.mockImplementation((command: string) =>
      makeFakeChild(0, command.includes('sub-step') ? (subStepCalls++ === 0 ? 30 : 0) : 0)
    )

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: buildPlannerGraph(),
      pipelineName: 'default'
    })

    const allCalls = win.webContents.send.mock.calls as [string, { stepName: string }][]
    const indicesOf = (channel: string): number[] =>
      allCalls.reduce<number[]>(
        (acc, [ch, payload], i) => (ch === channel && payload.stepName === 'sub-step' ? [...acc, i] : acc),
        []
      )
    const startedAt = indicesOf(IPC_CHANNELS.RUN_STEP_STARTED)
    const completedAt = indicesOf(IPC_CHANNELS.RUN_STEP_COMPLETED)

    expect(startedAt).toHaveLength(2) // one dispatched run per task
    expect(completedAt).toHaveLength(2)
    // Task B's run (the second dispatch) must not start until task A's run
    // (the first dispatch) has already completed.
    expect(startedAt[1]).toBeGreaterThan(completedAt[0])

    expect(startedNamesFor(win)).toContain('after')
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('independent tasks (no dependsOn between them) are still both dispatched with no forced ordering', async () => {
    mockPlannerProvider({
      tasks: [
        { name: 'A', dependsOn: [] },
        { name: 'B', dependsOn: [] }
      ]
    })
    mockSpawn.mockImplementation((command: string) => makeFakeChild(0, command.includes('sub-step') ? 10 : 0))

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: buildPlannerGraph(),
      pipelineName: 'default'
    })

    const started = startedNamesFor(win)
    expect(started.filter((s) => s === 'sub-step')).toHaveLength(2)
    expect(started).toContain('after')
  })

  it("the locked-rule option rejects a planner step whose output doesn't validate, taking its fallback edge instead of the per-item node", async () => {
    // Deliberately not valid JSON — the planner's raw output never parses.
    mockPlannerProvider('not-the-expected-shape')
    mockSpawn.mockImplementation((command: string) => makeFakeChild(0, command.includes('sub-step') ? 10 : 0))

    const planner = shellNode('planner', 'planner', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      step: { type: 'invoke-model', name: 'planner', model: 'ollama/x', plannerOutput: true },
      rules: [
        { id: 'planner-locked', kind: 'fallback', tier: 'locked', governanceScope: 'both', fallbackEdgeId: 'e-fallback' }
      ]
    })
    const perItem = shellNode('per-item', 'per-item', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 1, maxItems: null, allowsMixedTypes: true }],
      step: { type: 'per-item', name: 'per-item', subPipelineName: 'sub', waitForAll: true, plannerStepName: 'planner' }
    })
    const recover = shellNode('recover', 'recover', 'echo recover')
    const edges: Edge[] = [
      { id: 'e-default', sourceNodeId: 'planner', sourcePortId: 'out', targetNodeId: 'per-item', targetPortId: 'in' },
      { id: 'e-fallback', sourceNodeId: 'planner', sourcePortId: 'out', targetNodeId: 'recover', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'planner' }]
    const config = makeGraphConfig([planner, perItem, recover], edges, entryPoints) as ShopfloorConfig
    const subStep = shellNode('sub-step', 'sub-step', 'echo sub-step', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    config.pipelines['sub'] = {
      steps: [subStep.step],
      nodes: [subStep],
      edges: [],
      entryPoints: [{ id: 'sub-entry', kind: 'manual', targetNodeId: 'sub-step' }]
    }

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config,
      pipelineName: 'default'
    })

    // 'locked' never pauses for a gate — it goes straight to its fallback
    // edge (M1-06 semantics, reused verbatim), so 'per-item'/'sub-step' are
    // never reached, only 'recover' is.
    const started = startedNamesFor(win)
    expect(started).toContain('recover')
    expect(started).not.toContain('sub-step')
    expect(started).not.toContain('per-item')
    const gatePending = win.webContents.send.mock.calls.some(([ch]) => ch === IPC_CHANNELS.RUN_GATE_PENDING)
    expect(gatePending).toBe(false)

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('with no plannerStepName set, falls back to the flat unordered per-item dispatch unchanged', async () => {
    mockSpawn.mockImplementation((command: string) => makeFakeChild(0, command.includes('sub-step') ? 0 : 0))

    const item1 = shellNode('item1', 'item1', 'echo item1', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const item2 = shellNode('item2', 'item2', 'echo item2', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const perItem = shellNode('per-item', 'per-item', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 1, maxItems: null, allowsMixedTypes: true }],
      step: { type: 'per-item', name: 'per-item', subPipelineName: 'sub', waitForAll: true }
    })
    const edges: Edge[] = [
      { id: 'e1', sourceNodeId: 'item1', sourcePortId: 'out', targetNodeId: 'per-item', targetPortId: 'in' },
      { id: 'e2', sourceNodeId: 'item2', sourcePortId: 'out', targetNodeId: 'per-item', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [
      { id: 'e-item1', kind: 'manual', targetNodeId: 'item1' },
      { id: 'e-item2', kind: 'manual', targetNodeId: 'item2' }
    ]
    const config = makeGraphConfig([item1, item2, perItem], edges, entryPoints) as ShopfloorConfig
    const subStep = shellNode('sub-step', 'sub-step', 'echo sub-step', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    config.pipelines['sub'] = {
      steps: [subStep.step],
      nodes: [subStep],
      edges: [],
      entryPoints: [{ id: 'sub-entry', kind: 'manual', targetNodeId: 'sub-step' }]
    }

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config,
      pipelineName: 'default'
    })

    expect(startedNamesFor(win).filter((s) => s === 'sub-step')).toHaveLength(2)
  })
})

// ---------------------------------------------------------------------------
// M4-03: terminal tool stays invisible to governance-scope evaluation — the
// milestone's explicit non-goal is that calling the `terminal_exec` MCP tool
// mid-step produces no `RecordedResult` of its own, so a `governanceScope`-
// scoped rule on the containing step must behave identically whether or not
// the step happened to call it. Proven here by running the *same* planner
// step/rule graph twice — once where the fake provider calls `terminal_exec`
// mid-stream, once where it doesn't — and asserting the rule's branch
// decision (and the run's outcome) comes out identical either way.
// ---------------------------------------------------------------------------

describe('terminal tool invisibility to governance-scope rules (M4-03)', () => {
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
    mockSpawn.mockReset().mockImplementation(() => makeFakeChild(0))
  })

  afterEach(() => {
    db.close()
    vi.mocked(providerRegistry.get).mockReset()
  })

  function buildGraph() {
    const planner = shellNode('planner', 'planner', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      step: {
        type: 'invoke-model',
        name: 'planner',
        model: 'test-provider/x',
        plannerOutput: true,
        mcp_servers: ['shopfloor-terminal']
      },
      rules: [
        { id: 'planner-locked', kind: 'fallback', tier: 'locked', governanceScope: 'both', fallbackEdgeId: 'e-fallback' }
      ]
    })
    const after = shellNode('after', 'after', 'echo after')
    const recover = shellNode('recover', 'recover', 'echo recover')
    const edges: Edge[] = [
      { id: 'e-default', sourceNodeId: 'planner', sourcePortId: 'out', targetNodeId: 'after', targetPortId: 'in' },
      { id: 'e-fallback', sourceNodeId: 'planner', sourcePortId: 'out', targetNodeId: 'recover', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'planner' }]
    return makeGraphConfig([planner, after, recover], edges, entryPoints) as ShopfloorConfig
  }

  // Valid planner JSON — passes `validatePlannerOutput`, so `checkPassed` is
  // true and the 'locked' fallback rule (reused verbatim from M1-06) never
  // diverts to 'recover' regardless of what else happened mid-step.
  const validPlannerJson = { tasks: [{ name: 'only-task', dependsOn: [] }] }

  async function runWithProvider(execute: () => AsyncIterable<unknown>): Promise<string[]> {
    vi.mocked(providerRegistry.get).mockReturnValue({ name: 'test-provider', execute: execute as never })
    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: buildGraph(),
      pipelineName: 'default'
    })
    return startedNamesFor(win)
  }

  it('reaches the same branch whether or not the step called terminal_exec mid-execution', async () => {
    // Baseline: no tool call at all.
    const startedWithoutTool = await runWithProvider(() =>
      (async function* () {
        yield { type: 'token' as const, content: JSON.stringify(validPlannerJson), timestamp: Date.now() }
      })()
    )
    expect(startedWithoutTool).toContain('after')
    expect(startedWithoutTool).not.toContain('recover')
    const statusWithoutTool = (db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string })
      .status
    expect(statusWithoutTool).toBe('success')

    // Second run, same graph/rule, but the model also calls terminal_exec
    // mid-stream before producing its planner output.
    const runId2 = crypto.randomUUID()
    seedRun(db, runId2, taskId)
    runId = runId2
    const win2 = makeMockWin()
    win = win2

    const startedWithTool = await runWithProvider(() =>
      (async function* () {
        yield {
          type: 'tool-call' as const,
          content: JSON.stringify({ id: 't1', name: 'terminal_exec', args: { command: 'echo hi' } }),
          timestamp: Date.now()
        }
        yield { type: 'token' as const, content: JSON.stringify(validPlannerJson), timestamp: Date.now() }
      })()
    )

    // The tool call really happened and really produced a tool-result...
    const messages = db
      .prepare(`SELECT * FROM agent_messages WHERE run_id = ? AND step_name = 'planner' ORDER BY timestamp ASC`)
      .all(runId2) as { type: string; content: string }[]
    expect(messages.some((m) => m.type === 'tool-call')).toBe(true)
    const toolResult = messages.find((m) => m.type === 'tool-result')
    expect(toolResult).toBeDefined()
    if (toolResult == null) throw new Error('unreachable')
    expect(JSON.parse(toolResult.content)).toMatchObject({ id: 't1', name: 'terminal_exec' })

    // ...yet the rule's branch decision is identical to the no-tool-call run.
    expect(startedWithTool).toContain('after')
    expect(startedWithTool).not.toContain('recover')
    const statusWithTool = (db.prepare('SELECT status FROM runs WHERE id = ?').get(runId2) as { status: string })
      .status
    expect(statusWithTool).toBe('success')
  })
})

// ---------------------------------------------------------------------------
// M3-02: concurrent runs, run-limit queueing, file-overlap auto-pause
// ---------------------------------------------------------------------------

// Waits until `runId` has sent its terminal `RUN_COMPLETED`/`RUN_FAILED`
// event — sent right at the end of `executePipeline`'s try/catch, after
// every other side effect (quest-clear, auto-grading, recommendations,
// `writeBranchOutput`) has already settled. Polling `runs.status` instead
// (set earlier, at the very start of the success/failure path) can return
// before that trailing work finishes, which previously raced a test's own
// `afterEach` closing the db out from under it.
async function waitForRunTerminalEvent(
  win: ReturnType<typeof makeMockWin>,
  runId: string,
  timeoutMs = 3000
): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const done = (win.webContents.send.mock.calls as [string, { runId?: string }][]).some(
      ([ch, payload]) =>
        (ch === IPC_CHANNELS.RUN_COMPLETED || ch === IPC_CHANNELS.RUN_FAILED) && payload.runId === runId
    )
    if (done) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`Timed out waiting for run ${runId} to reach a terminal event`)
}

describe('concurrent runs & run-limit queueing (M3-02)', () => {
  let db: Database.Database
  let projectId: string
  let taskId: string
  let win: ReturnType<typeof makeMockWin>

  beforeEach(() => {
    projectId = crypto.randomUUID()
    taskId = crypto.randomUUID()
    db = getDatabase(':memory:')
    seedProject(db, projectId)
    seedTask(db, taskId, projectId)
    win = makeMockWin()
    mockCleanup.mockReset().mockResolvedValue(undefined)
    mockSpawn.mockReset().mockImplementation(() => makeFakeChild(0))
  })

  afterEach(() => {
    db.close()
  })

  function oneStepConfig() {
    const a = shellNode('a', 'a', 'echo a', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    return makeGraphConfig([a], [], [{ id: 'entry', kind: 'manual', targetNodeId: 'a' }])
  }

  it('starts a run immediately when under the project run-limit', async () => {
    setRunLimit(db, 2)
    const { runId } = await submitRun({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      config: oneStepConfig(),
      pipelineName: 'default'
    })

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    // Not 'queued' — either already running or already finished ('pending'/'running'/'success').
    expect(row.status).not.toBe('queued')

    // Let the run's own background execution finish before this test ends —
    // otherwise its still-in-flight continuation can hit this test's own
    // `afterEach`-closed db (see `waitForRunTerminalEvent`'s comment below).
    await waitForRunTerminalEvent(win, runId)
  })

  it('queues a run submitted over the limit, and auto-starts it once the first run finishes', async () => {
    setRunLimit(db, 1)
    // Slow enough for the first run to still be non-terminal when the second is submitted.
    mockSpawn.mockImplementation(() => makeFakeChild(0, 40))

    const taskId2 = crypto.randomUUID()
    seedTask(db, taskId2, projectId)

    const { runId: run1 } = await submitRun({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      config: oneStepConfig(),
      pipelineName: 'default'
    })
    const { runId: run2 } = await submitRun({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId: taskId2,
      config: oneStepConfig(),
      pipelineName: 'default'
    })

    const run2RowRightAfterSubmit = db.prepare('SELECT status FROM runs WHERE id = ?').get(run2) as {
      status: string
    }
    expect(run2RowRightAfterSubmit.status).toBe('queued')

    await waitForRunTerminalEvent(win, run1)
    await waitForRunTerminalEvent(win, run2)

    const run1Row = db.prepare('SELECT status FROM runs WHERE id = ?').get(run1) as { status: string }
    const run2Row = db.prepare('SELECT status FROM runs WHERE id = ?').get(run2) as { status: string }
    expect(run1Row.status).toBe('success')
    expect(run2Row.status).toBe('success')
  })

  it('persists pipeline_name on the runs row for both the immediate-start and queued-run INSERTs', async () => {
    setRunLimit(db, 1)
    mockSpawn.mockImplementation(() => makeFakeChild(0, 40))

    const taskId2 = crypto.randomUUID()
    seedTask(db, taskId2, projectId)

    // Immediate-start path (under the limit). `oneStepConfig()` only defines
    // a 'default' pipeline, so both calls use that name — this test is about
    // the column getting populated at each INSERT, not about distinct names
    // (that's covered in metrics-service.test.ts's multi-pipeline fixture).
    const { runId: run1 } = await submitRun({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      config: oneStepConfig(),
      pipelineName: 'default'
    })
    const run1Row = db.prepare('SELECT pipeline_name FROM runs WHERE id = ?').get(run1) as {
      pipeline_name: string | null
    }
    expect(run1Row.pipeline_name).toBe('default')

    // Queued path (over the limit — run1 is still mid-flight).
    const { runId: run2 } = await submitRun({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId: taskId2,
      config: oneStepConfig(),
      pipelineName: 'default'
    })
    const run2RowWhileQueued = db.prepare('SELECT status, pipeline_name FROM runs WHERE id = ?').get(run2) as {
      status: string
      pipeline_name: string | null
    }
    expect(run2RowWhileQueued.status).toBe('queued')
    expect(run2RowWhileQueued.pipeline_name).toBe('default')

    await waitForRunTerminalEvent(win, run1)
    await waitForRunTerminalEvent(win, run2)
  })

  it('auto-starts the oldest of several queued runs first', async () => {
    setRunLimit(db, 1)
    mockSpawn.mockImplementation(() => makeFakeChild(0, 40))

    const taskId2 = crypto.randomUUID()
    const taskId3 = crypto.randomUUID()
    seedTask(db, taskId2, projectId)
    seedTask(db, taskId3, projectId)

    const { runId: run1 } = await submitRun({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      config: oneStepConfig(),
      pipelineName: 'default'
    })
    const { runId: run2 } = await submitRun({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId: taskId2,
      config: oneStepConfig(),
      pipelineName: 'default'
    })
    const { runId: run3 } = await submitRun({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId: taskId3,
      config: oneStepConfig(),
      pipelineName: 'default'
    })

    // Wait for every run to reach its terminal event — not just run2 — so no
    // background execution is still in flight (e.g. run3 only just started,
    // or run1/run2's own post-success side effects haven't settled yet) when
    // this test ends and the next test's `afterEach` closes this db.
    await waitForRunTerminalEvent(win, run1)
    await waitForRunTerminalEvent(win, run2)
    await waitForRunTerminalEvent(win, run3)

    const run2Status = (db.prepare('SELECT status FROM runs WHERE id = ?').get(run2) as { status: string }).status
    const run3Status = (db.prepare('SELECT status FROM runs WHERE id = ?').get(run3) as { status: string }).status
    expect(run2Status).toBe('success')
    expect(run3Status).toBe('success')

    // Ordering: run2 (submitted before run3) must have already started
    // before run3 does — compare the global order of their RUN_STEP_STARTED
    // events, same technique the parallel-join test above uses.
    const allCalls = win.webContents.send.mock.calls as [string, { runId?: string }][]
    const firstStepStartedIndexFor = (targetRunId: string): number =>
      allCalls.findIndex(([ch, payload]) => ch === IPC_CHANNELS.RUN_STEP_STARTED && payload.runId === targetRunId)

    expect(firstStepStartedIndexFor(run2)).toBeLessThan(firstStepStartedIndexFor(run3))
  })
})

describe('file-overlap auto-pause (M3-02)', () => {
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
    mockSpawn.mockReset().mockImplementation(() => makeFakeChild(0))
  })

  afterEach(() => {
    db.close()
  })

  function touchingNode(touches_files: string[]) {
    return {
      id: 'a',
      name: 'a',
      step: { type: 'run-shell' as const, name: 'a', command: 'echo a', touches_files },
      inputPorts: [{ id: 'in', type: 'any' as const, minItems: 0, maxItems: null, allowsMixedTypes: true }],
      outputPorts: [{ id: 'out', type: 'any' as const, minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: []
    }
  }

  it('auto-pauses via the file-overlap stop gate when a non-terminal run already touched the file', async () => {
    const otherRunId = crypto.randomUUID()
    db.prepare("INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'running')").run(otherRunId, taskId)
    recordFileTouch(db, otherRunId, 'shared.txt')

    const node = touchingNode(['shared.txt'])
    const config = makeGraphConfig([node], [], [{ id: 'entry', kind: 'manual', targetNodeId: 'a' }])

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config,
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    const gateCall = (win.webContents.send.mock.calls as [string, Record<string, unknown>][]).find(
      ([ch]) => ch === IPC_CHANNELS.RUN_GATE_PENDING
    )
    expect(gateCall?.[1]).toMatchObject({ kind: 'file-overlap', stepName: 'a', filePath: 'shared.txt' })

    resolveGate(runId, 'a', 'approve')
    await pipelinePromise

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
    expect(getFileTouchesForRun(db, runId).map((t) => t.filePath)).toContain('shared.txt')
  })

  it('aborts the step when a file-overlap gate is rejected', async () => {
    const otherRunId = crypto.randomUUID()
    db.prepare("INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'running')").run(otherRunId, taskId)
    recordFileTouch(db, otherRunId, 'shared.txt')

    const node = touchingNode(['shared.txt'])
    const config = makeGraphConfig([node], [], [{ id: 'entry', kind: 'manual', targetNodeId: 'a' }])

    const pipelinePromise = executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config,
      pipelineName: 'default'
    })

    await waitForChannel(win, IPC_CHANNELS.RUN_GATE_PENDING)
    resolveGate(runId, 'a', 'reject')
    await pipelinePromise

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('failed')
    // Never claimed the file — the pause was rejected, not approved.
    expect(getFileTouchesForRun(db, runId).map((t) => t.filePath)).not.toContain('shared.txt')
  })

  it('never pauses when the only other touch is from an already-terminal run', async () => {
    const otherRunId = crypto.randomUUID()
    db.prepare("INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'success')").run(otherRunId, taskId)
    recordFileTouch(db, otherRunId, 'shared.txt')

    const node = touchingNode(['shared.txt'])
    const config = makeGraphConfig([node], [], [{ id: 'entry', kind: 'manual', targetNodeId: 'a' }])

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config,
      pipelineName: 'default'
    })

    expect(win.webContents.send.mock.calls.some(([ch]) => ch === IPC_CHANNELS.RUN_GATE_PENDING)).toBe(false)
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
    expect(getFileTouchesForRun(db, runId).map((t) => t.filePath)).toContain('shared.txt')
  })
})

describe('M5-07: execution-time model override', () => {
  let projectId: string
  let taskId: string
  let runId: string
  let db: Database.Database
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
  })

  afterEach(() => {
    db.close()
    vi.mocked(providerRegistry.get).mockReset()
  })

  // M5-07's AC and QA note require exercising the *real* parser, not a
  // hand-built config — "diff the pipeline's saved definition before and
  // after an overridden run" only means something if the definition came
  // from an actual shopfloor.yaml parse in the first place.
  const YAML_WITH_MODEL = `
version: 1

project:
  name: override-test

pipelines:
  default:
    steps:
      - type: invoke-model
        name: Run agent
        model: ollama/original-model

gates: {}
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers:
    manual: true
`.trim()

  function mockRecordingProvider(): { calls: Array<{ model?: string }> } {
    const calls: Array<{ model?: string }> = []
    vi.mocked(providerRegistry.get).mockReturnValue({
      name: 'ollama',
      execute: (step: { model?: string }) => {
        calls.push(step)
        return (async function* () {
          yield { type: 'token' as const, content: 'ok', timestamp: Date.now() }
        })()
      }
    })
    return { calls }
  }

  it("executes every invoke-model step with the override model and leaves the pipeline's own stored model unchanged", async () => {
    const { config, errors } = parseShopfloorYaml(YAML_WITH_MODEL)
    expect(errors).toHaveLength(0)
    expect(config).not.toBeNull()
    const { calls } = mockRecordingProvider()

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: config as ShopfloorConfig,
      pipelineName: 'default',
      modelOverride: 'anthropic/override-model'
    })

    // The override reached the provider call for the step's actual execution...
    expect(calls).toHaveLength(1)
    expect(calls[0].model).toBe('anthropic/override-model')

    // ...without ever mutating the live step object inside the parsed config
    // (the same object a second run in this process would reuse)...
    const storedStep = (config as ShopfloorConfig).pipelines.default.steps[0] as { model: string }
    expect(storedStep.model).toBe('ollama/original-model')

    // ...and re-parsing the identical YAML source "on disk" afterward
    // produces the identical model — the overridden run never wrote back to
    // the pipeline's saved definition either.
    const reparsed = parseShopfloorYaml(YAML_WITH_MODEL)
    const reparsedStep = reparsed.config?.pipelines.default.steps[0] as { model: string }
    expect(reparsedStep.model).toBe('ollama/original-model')

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string }
    expect(row.status).toBe('success')
  })

  it('falls back to each step\'s own authored model when no override is given (default, unaffected behavior)', async () => {
    const { config } = parseShopfloorYaml(YAML_WITH_MODEL)
    const { calls } = mockRecordingProvider()

    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      runId,
      config: config as ShopfloorConfig,
      pipelineName: 'default'
    })

    expect(calls).toHaveLength(1)
    expect(calls[0].model).toBe('ollama/original-model')
  })

  it('threads the override through submitRun into the pipeline execution it starts', async () => {
    const { config } = parseShopfloorYaml(YAML_WITH_MODEL)
    const { calls } = mockRecordingProvider()

    // The `beforeEach`-seeded run is 'pending' (an active slot) — settle it
    // first so submitRun's own run-limit check doesn't queue the new run
    // behind it instead of starting it immediately.
    db.prepare("UPDATE runs SET status = 'success' WHERE id = ?").run(runId)

    const { runId: submittedRunId } = await submitRun({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath: '/tmp/p',
      taskId,
      config: config as ShopfloorConfig,
      pipelineName: 'default',
      modelOverride: 'anthropic/override-model'
    })

    await waitForRunTerminal(db, submittedRunId)
    expect(calls).toHaveLength(1)
    expect(calls[0].model).toBe('anthropic/override-model')
  })
})

async function waitForRunTerminal(db: Database.Database, runId: string, timeoutMs = 4000): Promise<void> {
  const start = Date.now()
  for (;;) {
    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string } | undefined
    if (row != null && (row.status === 'success' || row.status === 'failed')) return
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for run to reach a terminal status')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

function startedNamesFor(win: ReturnType<typeof makeMockWin>): string[] {
  return (win.webContents.send.mock.calls as [string, { stepName: string }][])
    .filter(([ch]) => ch === IPC_CHANNELS.RUN_STEP_STARTED)
    .map(([, payload]) => payload.stepName)
}
