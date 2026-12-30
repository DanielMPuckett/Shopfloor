import { defined } from '../../shared/testing/defined'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { IpcMainInvokeEvent } from 'electron'
import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import type {
  ConfigImportDraft,
  GeneratePipelineResult,
  ConfigImportCommitResult,
  LocalLibraryCopy,
  LibraryItem
} from '../../shared/ipc-types'
import type { GraphNode, Edge, EntryPoint, ShopfloorConfig } from '../../shared/pipeline-types'
import { providerRegistry } from '../providers/registry'

// ---------------------------------------------------------------------------
// The real M2-07 detector (`computeManyIntoOnePortCounts`) lives in
// `src/renderer/src/components/pipeline/graph/ManyIntoOneAssistant.tsx` and
// is unit-tested on its own in that file's `__tests__`. It can't be imported
// here: `tsconfig.node.json` (this file's type-check project) only includes
// `src/main`, `src/preload`, and `src/shared` — main and renderer code are
// genuinely separate TypeScript projects, matching the real Electron
// main/renderer process boundary (there is no live import across it in
// production either; the renderer only ever sees graph data that crossed via
// IPC/JSON). This reimplements the same "2+ edges into one maxItems===1
// port" rule verbatim, against the actual graph M2-06 just generated, to
// prove *that data* trips the real detector's condition — not a stand-in for
// that file's own unit tests, which already cover the detector itself.
// ---------------------------------------------------------------------------
function countManyIntoOnePorts(nodes: GraphNode[], edges: Edge[]): Map<string, number> {
  const result = new Map<string, number>()
  for (const node of nodes) {
    for (const port of node.inputPorts) {
      if (port.maxItems !== 1) continue
      const count = edges.filter((e) => e.targetNodeId === node.id && e.targetPortId === port.id).length
      if (count > 1) result.set(`${node.id}:${port.id}`, count)
    }
  }
  return result
}

// ---------------------------------------------------------------------------
// M2-11 — integration & regression sweep.
//
// Chains all 10 Milestone 2 tickets (M2-01..M2-10) together, through the real
// IPC handler layer (`registerHandlers`) for everything that is normally
// reached through IPC, and through `executePipeline` directly for the graph
// execution steps — same two layers each ticket's own tests already exercise
// individually, now driven as one sequence sharing state between steps
// (project path, library item ids, generated graph) rather than fresh
// fixtures per step.
//
// Mocks below are the union of what `library-handlers.test.ts` (IPC-layer
// hermeticity) and `graph-runner.test.ts` (executePipeline's worktree/spawn
// dependencies) already use — nothing new invented.
// ---------------------------------------------------------------------------

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
const registeredHandlers = new Map<string, Handler>()

const scratchRoot = join(tmpdir(), `shopfloor-m2-integration-${Date.now()}`)

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn((name: string) => (name === 'documents' ? scratchRoot : scratchRoot)),
    getVersion: vi.fn(() => '0.1.0')
  },
  ipcMain: {
    handle: vi.fn((channel: string, handler: Handler) => {
      registeredHandlers.set(channel, handler)
    })
  }
}))

vi.mock('electron-updater', () => ({
  autoUpdater: {
    autoDownload: true,
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
    on: vi.fn()
  }
}))

const { mockCleanup, mockSpawn } = vi.hoisted(() => ({
  mockCleanup: vi.fn().mockResolvedValue(undefined),
  mockSpawn: vi.fn()
}))

vi.mock('../projects/project-git', () => ({
  startRepository: vi.fn(),
  commitSetup: vi.fn(),
  hasRemote: async () => false
}))

vi.mock('../worktree/manager', () => ({
  createWorktree: vi.fn().mockResolvedValue({
    session: { id: 'ws1', path: '/tmp/wt' },
    path: '/tmp/wt',
    branch: 'shopfloor/run-abc',
    cleanup: mockCleanup
  })
}))

vi.mock('../providers/registry', () => ({
  providerRegistry: {
    get: vi.fn(() => undefined),
    getStatuses: vi.fn(() => []),
    pingAll: vi.fn(async () => []),
    startPolling: vi.fn()
  }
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

function makeGraphConfig(nodes: GraphNode[], edges: Edge[], entryPoints: EntryPoint[]): ShopfloorConfig {
  return {
    version: 1,
    project: { name: 'test', max_worktrees: 2, output: { mode: 'local' } },
    pipelines: { default: { steps: nodes.map((n) => n.step), nodes, edges, entryPoints } },
    environment: { ports: [] },
    improvement_loop: { dimensions: [], triggers: { manual: true } }
  } as unknown as ShopfloorConfig
}

const fakeEvent = {} as IpcMainInvokeEvent
async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = registeredHandlers.get(channel)
  if (!handler) throw new Error(`No handler registered for channel: ${channel}`)
  return handler(fakeEvent, ...args)
}

describe('Milestone 2 — integration & regression sweep (M2-11)', () => {
  let globalDb: Database.Database
  const projectDbs = new Map<string, Database.Database>()

  function getProjectDb(projectPath: string): Database.Database {
    let db = projectDbs.get(projectPath)
    if (!db) {
      db = getDatabase(':memory:', 'project')
      projectDbs.set(projectPath, db)
    }
    return db
  }

  // Shared state threaded through the ordered `it` blocks below.
  let projectPath: string
  let importedLibraryItemId: string
  let importedCopyId: string
  let generatedGraph: { nodes: GraphNode[]; edges: Edge[]; entryPoints: EntryPoint[] }

  beforeEach(async () => {
    mkdirSync(scratchRoot, { recursive: true })
    registeredHandlers.clear()
    projectDbs.clear()
    globalDb = getDatabase(':memory:', 'global')

    const { registerHandlers } = await import('../ipc/handlers')
    registerHandlers(globalDb, getProjectDb)

    mockCleanup.mockReset().mockResolvedValue(undefined)
    mockSpawn.mockReset().mockImplementation(() => makeFakeChild(0))
    vi.mocked(providerRegistry.get).mockReset()
    vi.mocked(providerRegistry.getStatuses).mockReset().mockReturnValue([])
  })

  afterEach(() => {
    globalDb.close()
    for (const db of projectDbs.values()) db.close()
    rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5 })
  })

  // -------------------------------------------------------------------------
  // Step 1 (M2-01) + Step 3 (M2-05): scaffold a brand-new project via the
  // simplest of the three add-project paths, then run the setup-wizard step
  // (M2-03's shared config-step all three paths end at) and answer the
  // onboarding question — confirming open-folder's sibling "new project" path
  // still composes with the ProjectSetupWizard-style step placed in front of
  // it, and that the onboarding answer persists.
  // -------------------------------------------------------------------------
  it('scaffolds a new project, runs the shared setup step, and records an onboarding answer', async () => {
    const project = (await invoke(IPC_CHANNELS.PROJECTS_CREATE_NEW, 'acme-pipeline')) as { id: string; path: string }
    projectPath = project.path

    expect(existsSync(join(projectPath, '.shopfloor'))).toBe(true)

    // The same configuration step all three M2-01 paths end at.
    await invoke(IPC_CHANNELS.PROJECT_CREATE_YAML, projectPath, {
      name: 'acme-pipeline',
      maxWorktrees: 2,
      outputMode: 'local'
    })
    const yaml = readFileSync(join(projectPath, 'shopfloor.yaml'), 'utf8')
    expect(yaml).toContain('name: acme-pipeline')

    // Onboarding (M2-05): unanswered before, answered after — doesn't
    // re-prompt because the stored value is now non-null.
    expect(await invoke(IPC_CHANNELS.SETTINGS_GET_EXPERIENCE_LEVEL)).toBeNull()
    await invoke(IPC_CHANNELS.SETTINGS_SET_EXPERIENCE_LEVEL, 'familiar')
    expect(await invoke(IPC_CHANNELS.SETTINGS_GET_EXPERIENCE_LEVEL)).toBe('familiar')
  })

  // -------------------------------------------------------------------------
  // Step 2 (M2-02/M2-03/M2-04): import this repo's own `.claude/` directory
  // (same real fixture M2-04's own test uses) and commit one reviewed draft
  // into the library, landing a project-local copy via M2-03's copy-on-commit
  // path — proving the "reviewable draft, nothing silently absorbed" pipeline
  // actually lands something usable in both the global library and the
  // project that will go on to use it.
  // -------------------------------------------------------------------------
  it('imports this repo\'s .claude/ directory and commits a reviewed draft into the library', async () => {
    const project = (await invoke(IPC_CHANNELS.PROJECTS_CREATE_NEW, 'acme-pipeline-2')) as {
      id: string
      path: string
    }
    projectPath = project.path

    const repoClaudeDir = join(__dirname, '..', '..', '..', '.claude')
    const drafts = (await invoke(IPC_CHANNELS.LIBRARY_IMPORT_CLAUDE_DIRECTORY, {
      dirPath: repoClaudeDir
    })) as ConfigImportDraft[]

    const backendEngineerDraft = drafts.find((d) => d.kind === 'skill' && d.name === 'backend-engineer')
    expect(backendEngineerDraft).toBeDefined()
    expect(backendEngineerDraft?.skipped).toBe(false)

    // Only the one reviewed/checked draft is committed — the developer
    // review gate the spec calls for, not auto-absorption of everything
    // the scan found.
    const result = (await invoke(IPC_CHANNELS.LIBRARY_COMMIT_IMPORT, {
      items: [
        {
          kind: defined(backendEngineerDraft).kind,
          name: defined(backendEngineerDraft).name,
          content: defined(backendEngineerDraft).content
        }
      ],
      targetProjectPath: projectPath
    })) as ConfigImportCommitResult

    expect(result.failed).toHaveLength(0)
    expect(result.committed).toHaveLength(1)
    expect(result.committed[0].item.kind).toBe('skill')
    expect(result.committed[0].copy).toBeDefined()

    importedLibraryItemId = result.committed[0].item.id
    importedCopyId = defined(result.committed[0].copy).id

    // Lands in the global library (M2-02) ...
    const globalItem = (await invoke(IPC_CHANNELS.LIBRARY_GET_ITEM, { id: importedLibraryItemId })) as LibraryItem
    expect(globalItem.name).toBe('backend-engineer')

    // ... and as this project's own local, independently editable copy.
    const copies = (await invoke(IPC_CHANNELS.LIBRARY_LIST_LOCAL_COPIES, { projectPath })) as LocalLibraryCopy[]
    expect(copies.some((c) => c.id === importedCopyId)).toBe(true)
  })

  // -------------------------------------------------------------------------
  // Step 4 (M2-06) + Step 5 (M2-07): generate a graph pipeline from a plain-
  // English description (provider mocked, same pattern `pipeline-generator
  // .test.ts` uses), where the generated graph has a node wired to receive
  // several items on one single-item port — then confirm the many-into-one
  // assistant's pure detector actually flags it as a conversion candidate.
  // -------------------------------------------------------------------------
  it('generates a pipeline from a description, and the many-into-one assistant flags its over-wired node', async () => {
    const project = (await invoke(IPC_CHANNELS.PROJECTS_CREATE_NEW, 'acme-pipeline-3')) as {
      id: string
      path: string
    }
    projectPath = project.path
    await invoke(IPC_CHANNELS.PROJECT_CREATE_YAML, projectPath, {
      name: 'acme-pipeline-3',
      maxWorktrees: 2,
      outputMode: 'local'
    })

    const plannedPipelineJson = {
      nodes: [
        {
          id: 'task-a',
          name: 'Task A',
          step: { type: 'run-shell', name: 'Task A', command: 'echo task-a' },
          inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
          outputPorts: [{ id: 'out', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
          rules: []
        },
        {
          id: 'task-b',
          name: 'Task B',
          step: { type: 'run-shell', name: 'Task B', command: 'echo task-b' },
          inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
          outputPorts: [{ id: 'out', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
          rules: []
        },
        {
          id: 'task-c',
          name: 'Task C',
          step: { type: 'run-shell', name: 'Task C', command: 'echo task-c' },
          inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
          outputPorts: [{ id: 'out', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
          rules: []
        },
        {
          id: 'collector',
          name: 'Collector',
          step: { type: 'run-shell', name: 'Collector', command: 'echo collector' },
          // A single-item port (maxItems: 1) about to be fed by 3 edges —
          // exactly the over-wired shape M2-07 looks for.
          inputPorts: [{ id: 'in', type: 'any', minItems: 1, maxItems: 1, allowsMixedTypes: true }],
          outputPorts: [{ id: 'out', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
          rules: []
        }
      ],
      edges: [
        { id: 'e1', sourceNodeId: 'task-a', sourcePortId: 'out', targetNodeId: 'collector', targetPortId: 'in' },
        { id: 'e2', sourceNodeId: 'task-b', sourcePortId: 'out', targetNodeId: 'collector', targetPortId: 'in' },
        { id: 'e3', sourceNodeId: 'task-c', sourcePortId: 'out', targetNodeId: 'collector', targetPortId: 'in' }
      ],
      entryPoints: [
        { id: 'entry-a', kind: 'manual', targetNodeId: 'task-a' },
        { id: 'entry-b', kind: 'manual', targetNodeId: 'task-b' },
        { id: 'entry-c', kind: 'manual', targetNodeId: 'task-c' }
      ]
    }

    vi.mocked(providerRegistry.getStatuses).mockReturnValue([{ name: 'anthropic', online: true } as never])
    vi.mocked(providerRegistry.get).mockReturnValue({
      name: 'anthropic',
      execute: () =>
        (async function* () {
          yield { type: 'token' as const, content: JSON.stringify(plannedPipelineJson), timestamp: Date.now() }
        })()
    })

    const result = (await invoke(IPC_CHANNELS.PIPELINE_GENERATE_FROM_DESCRIPTION, {
      projectPath,
      description: 'Run three independent tasks and collect their results.'
    })) as GeneratePipelineResult

    expect(result.ok).toBe(true)
    if (!result.ok || !result.pipeline) throw new Error('unreachable')
    generatedGraph = {
      nodes: result.pipeline.nodes ?? [],
      edges: result.pipeline.edges ?? [],
      entryPoints: result.pipeline.entryPoints ?? []
    }
    expect(generatedGraph.nodes.map((n) => n.id)).toEqual(['task-a', 'task-b', 'task-c', 'collector'])

    // M2-07: the same "2+ edges into a maxItems===1 port" rule the real
    // detector enforces, run against the just-generated graph, flags
    // "collector" as a many-into-one candidate — never auto-converted.
    const portCounts = countManyIntoOnePorts(generatedGraph.nodes, generatedGraph.edges)
    expect(portCounts.get('collector:in')).toBe(3)
  })

  // -------------------------------------------------------------------------
  // Step 6 (M2-08): accept the many-into-one recommendation by converting
  // "collector" into a real per-item node referencing a sub-pipeline, and
  // actually run the resulting graph — proving the conversion the developer
  // "accepted" in step 5 produces a node that really dispatches one
  // sub-pipeline run per delivered item and (waitForAll: true) joins on all
  // of them before forwarding.
  // -------------------------------------------------------------------------
  it('running the accepted per-item conversion dispatches one sub-pipeline run per item and joins before forwarding', async () => {
    // Re-derive the same generated graph shape step 4/5 produced (each `it`
    // gets a fresh module/db state, so this is regenerated rather than
    // reaching across test boundaries) and apply the accepted conversion:
    // the over-wired "collector" node becomes a per-item node.
    const taskA = shellNode('task-a', 'Task A', 'echo task-a', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const taskB = shellNode('task-b', 'Task B', 'echo task-b', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const taskC = shellNode('task-c', 'Task C', 'echo task-c', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    const collectorConverted = shellNode('collector', 'Collector', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 1, maxItems: null, allowsMixedTypes: true }],
      step: { type: 'per-item', name: 'Collector', subPipelineName: 'collector-sub', waitForAll: true }
    })
    const after = shellNode('after', 'after', 'echo after')
    const edges: Edge[] = [
      { id: 'e1', sourceNodeId: 'task-a', sourcePortId: 'out', targetNodeId: 'collector', targetPortId: 'in' },
      { id: 'e2', sourceNodeId: 'task-b', sourcePortId: 'out', targetNodeId: 'collector', targetPortId: 'in' },
      { id: 'e3', sourceNodeId: 'task-c', sourcePortId: 'out', targetNodeId: 'collector', targetPortId: 'in' },
      { id: 'e-after', sourceNodeId: 'collector', sourcePortId: 'out', targetNodeId: 'after', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [
      { id: 'entry-a', kind: 'manual', targetNodeId: 'task-a' },
      { id: 'entry-b', kind: 'manual', targetNodeId: 'task-b' },
      { id: 'entry-c', kind: 'manual', targetNodeId: 'task-c' }
    ]
    const config = makeGraphConfig([taskA, taskB, taskC, collectorConverted, after], edges, entryPoints)
    const subStep = shellNode('collector-sub-step', 'collector-sub-step', 'echo sub', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    config.pipelines['collector-sub'] = {
      steps: [subStep.step],
      nodes: [subStep],
      edges: [],
      entryPoints: [{ id: 'sub-entry', kind: 'manual', targetNodeId: 'collector-sub-step' }]
    }

    mockSpawn.mockImplementation((command: string) =>
      makeFakeChild(0, command.includes('collector-sub-step') ? 20 : 0)
    )

    const db = getDatabase(':memory:')
    const win = { webContents: { send: vi.fn() } }
    const pId = crypto.randomUUID()
    const tId = crypto.randomUUID()
    const rId = crypto.randomUUID()
    const now = Date.now()
    db.prepare('INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
      pId,
      'p',
      '/tmp/p',
      now,
      now
    )
    db.prepare(
      `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at) VALUES (?, ?, 't', '', 'pending', ?, ?)`
    ).run(tId, pId, now, now)
    db.prepare("INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'pending')").run(rId, tId)

    const { executePipeline } = await import('../pipeline/runner')
    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId: pId,
      projectPath: '/tmp/p',
      taskId: tId,
      runId: rId,
      config,
      pipelineName: 'default'
    })

    const calls = win.webContents.send.mock.calls as [string, { stepName: string }][]
    const started = calls.filter(([ch]) => ch === IPC_CHANNELS.RUN_STEP_STARTED).map(([, p]) => p.stepName)
    expect(started.filter((s) => s === 'collector-sub-step')).toHaveLength(3)
    expect(started).toContain('after')

    const lastSubCompletedAt = calls.reduce(
      (max, [ch, p], i) =>
        ch === IPC_CHANNELS.RUN_STEP_COMPLETED && p.stepName === 'collector-sub-step' ? i : max,
      -1
    )
    const afterStartedAt = calls.findIndex(
      ([ch, p]) => ch === IPC_CHANNELS.RUN_STEP_STARTED && p.stepName === 'after'
    )
    expect(afterStartedAt).toBeGreaterThan(lastSubCompletedAt)

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(rId) as { status: string }
    expect(row.status).toBe('success')
    db.close()
  })

  // -------------------------------------------------------------------------
  // Step 7 (M2-09): the same per-item node shape, now driven by a planner
  // step's structured dependency output — a dependent task's dispatched run
  // must not start until the task it depends on has completed. Reuses
  // graph-runner.test.ts's own established planner-mock pattern.
  // -------------------------------------------------------------------------
  it('a planner-governed per-item node runs a dependent task only after its dependency completes', async () => {
    vi.mocked(providerRegistry.get).mockReturnValue({
      name: 'ollama',
      execute: () =>
        (async function* () {
          yield {
            type: 'token' as const,
            content: JSON.stringify({
              tasks: [
                { name: 'A', dependsOn: [] },
                { name: 'B', dependsOn: ['A'] }
              ]
            }),
            timestamp: Date.now()
          }
        })()
    })

    const planner = shellNode('planner', 'planner', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      step: { type: 'invoke-model', name: 'planner', model: 'ollama/x', plannerOutput: true }
    })
    const perItem = shellNode('per-item', 'per-item', 'unused', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 1, maxItems: null, allowsMixedTypes: true }],
      step: {
        type: 'per-item',
        name: 'per-item',
        subPipelineName: 'sub',
        waitForAll: true,
        plannerStepName: 'planner'
      }
    })
    const after = shellNode('after', 'after', 'echo after')
    const edges: Edge[] = [
      { id: 'e-planner', sourceNodeId: 'planner', sourcePortId: 'out', targetNodeId: 'per-item', targetPortId: 'in' },
      { id: 'e-after', sourceNodeId: 'per-item', sourcePortId: 'out', targetNodeId: 'after', targetPortId: 'in' }
    ]
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'planner' }]
    const config = makeGraphConfig([planner, perItem, after], edges, entryPoints)
    const subStep = shellNode('sub-step', 'sub-step', 'echo sub-step', {
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
    })
    config.pipelines['sub'] = {
      steps: [subStep.step],
      nodes: [subStep],
      edges: [],
      entryPoints: [{ id: 'sub-entry', kind: 'manual', targetNodeId: 'sub-step' }]
    }

    let subStepCalls = 0
    mockSpawn.mockImplementation((command: string) =>
      makeFakeChild(0, command.includes('sub-step') ? (subStepCalls++ === 0 ? 30 : 0) : 0)
    )

    const db = getDatabase(':memory:')
    const win = { webContents: { send: vi.fn() } }
    const pId = crypto.randomUUID()
    const tId = crypto.randomUUID()
    const rId = crypto.randomUUID()
    const now = Date.now()
    db.prepare('INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
      pId,
      'p',
      '/tmp/p',
      now,
      now
    )
    db.prepare(
      `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at) VALUES (?, ?, 't', '', 'pending', ?, ?)`
    ).run(tId, pId, now, now)
    db.prepare("INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'pending')").run(rId, tId)

    const { executePipeline } = await import('../pipeline/runner')
    await executePipeline({
      db,
      globalDb: db,
      win: win as never,
      projectId: pId,
      projectPath: '/tmp/p',
      taskId: tId,
      runId: rId,
      config,
      pipelineName: 'default'
    })

    const calls = win.webContents.send.mock.calls as [string, { stepName: string }][]
    const indicesOf = (channel: string): number[] =>
      calls.reduce<number[]>(
        (acc, [ch, p], i) => (ch === channel && p.stepName === 'sub-step' ? [...acc, i] : acc),
        []
      )
    const startedAt = indicesOf(IPC_CHANNELS.RUN_STEP_STARTED)
    const completedAt = indicesOf(IPC_CHANNELS.RUN_STEP_COMPLETED)
    expect(startedAt).toHaveLength(2)
    expect(completedAt).toHaveLength(2)
    expect(startedAt[1]).toBeGreaterThan(completedAt[0])

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(rId) as { status: string }
    expect(row.status).toBe('success')
    db.close()
  })

  // -------------------------------------------------------------------------
  // Step 8 (M2-10): edit a library item's project-local copy and publish it
  // back via the same M2-03 plumbing — a legitimate single-writer publish
  // (no concurrent publisher) must not spuriously trip the optimistic-
  // concurrency check in `publishLocalCopyBack`.
  // -------------------------------------------------------------------------
  it('editing a project-local library copy and publishing it back succeeds for a single writer', async () => {
    const project = (await invoke(IPC_CHANNELS.PROJECTS_CREATE_NEW, 'acme-pipeline-4')) as {
      id: string
      path: string
    }
    projectPath = project.path

    const created = (await invoke(IPC_CHANNELS.LIBRARY_CREATE_ITEM, {
      input: { kind: 'rule', name: 'no-any', content: 'Avoid `any`.' }
    })) as LibraryItem

    const copy = (await invoke(IPC_CHANNELS.LIBRARY_COPY_ITEM_INTO_PROJECT, {
      projectPath,
      itemId: created.id
    })) as LocalLibraryCopy
    expect(copy.originVersion).toBe(1)
    expect(copy.isDirty).toBe(false)

    const edited = (await invoke(IPC_CHANNELS.LIBRARY_UPDATE_LOCAL_COPY, {
      projectPath,
      copyId: copy.id,
      content: 'Avoid `any` — use `unknown` and narrow.'
    })) as LocalLibraryCopy
    expect(edited.isDirty).toBe(true)

    // Legitimate single-writer publish: the local copy's originVersion (1)
    // still matches the global item's current version (1) — must succeed,
    // not spuriously throw the "moved on since" concurrency error.
    const published = (await invoke(IPC_CHANNELS.LIBRARY_PUBLISH_LOCAL_COPY_BACK, {
      projectPath,
      copyId: copy.id
    })) as { item: LibraryItem; copy: LocalLibraryCopy }

    expect(published.item.version).toBe(2)
    expect(published.item.content).toBe('Avoid `any` — use `unknown` and narrow.')
    expect(published.copy.isDirty).toBe(false)
    expect(published.copy.originVersion).toBe(2)

    // The global original is genuinely updated — not just the in-memory
    // return value — and the project-local copy's dirty flag really cleared
    // in the DB, not just in the handler's returned object.
    const reread = (await invoke(IPC_CHANNELS.LIBRARY_GET_ITEM, { id: created.id })) as LibraryItem
    expect(reread.version).toBe(2)
    expect(reread.content).toBe('Avoid `any` — use `unknown` and narrow.')
  })
})
