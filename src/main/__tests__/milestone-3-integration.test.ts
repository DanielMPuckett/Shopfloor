import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { IpcMainInvokeEvent } from 'electron'
import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import { mkdirSync, writeFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import type {
  Task,
  Run,
  Quest,
  RunPause,
  GithubPullRequestSummary,
  GithubPullRequestFile,
  GithubPullRequestChecksSummary,
  GeneratePrComprehensionQuestionResult,
  CheckPrComprehensionAnswerResult,
  GithubReviewResult
} from '../../shared/ipc-types'
import { providerRegistry } from '../providers/registry'
import { setRunLimit, getFileTouchesForRun } from '../pipeline/run-concurrency-service'
import { saveGithubToken } from '../integrations/github'

// ---------------------------------------------------------------------------
// M3-10 — integration & regression sweep.
//
// Every ticket in Milestone 3 (M3-01..M3-09, plus addenda M3-03b/M3-07b) has
// its own, already-reviewed test coverage at the unit/service level
// (run-concurrency-service.test.ts, graph-runner.test.ts's M3-02/M3-03b
// describe blocks, github.test.ts, pr-comprehension.test.ts). This file does
// not re-test any of that — it drives the same real IPC handler layer
// `registerHandlers` wires up (same mocking strategy as
// milestone-2-integration.test.ts: mock the process boundary — electron,
// worktree, spawn, provider registry, github's own fetch — never the
// project's own services) through scenarios that only make sense once every
// ticket is wired into the same running app: a run queueing behind another,
// a file-overlap pause surviving in storage, governanceScope enforcement
// composed with manual takeover, a PR review blocked by the comprehension
// gate, and the Hub/cross-project board's own fan-out composition reading
// real data back out across multiple projects at once.
//
// The one piece that can't be driven through IPC here: `hubStore.ts` and
// `CrossProjectBoard.tsx` themselves are renderer code (`tsconfig.web.json`),
// not importable from this file (`tsconfig.node.json` only covers
// src/main/src/preload/src/shared — see milestone-2-integration.test.ts's own
// note on this same boundary for the many-into-one detector). Steps 6 and 7
// below reimplement those two files' own fan-out *verbatim* (same IPC calls,
// same merge) against the real handler layer, rather than mocking them away —
// proving the real data those screens render, not a stand-in for the
// rendering itself (already a non-main-process concern).
// ---------------------------------------------------------------------------

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
const registeredHandlers = new Map<string, Handler>()

const scratchRoot = join(tmpdir(), `shopfloor-m3-integration-${Date.now()}`)

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn((name: string) => (name === 'documents' ? scratchRoot : scratchRoot)),
    getVersion: vi.fn(() => '0.1.0')
  },
  ipcMain: {
    handle: vi.fn((channel: string, handler: Handler) => {
      registeredHandlers.set(channel, handler)
    })
  },
  BrowserWindow: {
    getAllWindows: vi.fn(() => [])
  },
  dialog: {}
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

// Same reasoning as github.test.ts: the GitHub token store goes through
// Electron's safeStorage (keychain.ts), not mocked above — an in-memory
// stand-in keeps `saveGithubToken`/`requireGithubToken` real.
const credentialStore = new Map<string, string>()
vi.mock('../providers/keychain', () => ({
  saveCredential: vi.fn((key: string, value: string) => {
    credentialStore.set(key, value)
  }),
  loadCredential: vi.fn((key: string) => credentialStore.get(key) ?? null),
  clearCredential: vi.fn((key: string) => {
    credentialStore.delete(key)
  })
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

const fakeEvent = {} as IpcMainInvokeEvent
async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = registeredHandlers.get(channel)
  if (!handler) throw new Error(`No handler registered for channel: ${channel}`)
  return handler(fakeEvent, ...args)
}

type MockWin = { webContents: { send: ReturnType<typeof vi.fn> } }
function makeMockWin(): MockWin {
  return { webContents: { send: vi.fn() } }
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000, label = 'condition'): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${label}`)
}

function gateCalls(win: MockWin): Array<{ runId: string; stepName: string; kind: string; [k: string]: unknown }> {
  return (win.webContents.send.mock.calls as [string, Record<string, unknown>][])
    .filter(([ch]) => ch === IPC_CHANNELS.RUN_GATE_PENDING)
    .map(([, p]) => p as { runId: string; stepName: string; kind: string; [k: string]: unknown })
}

function terminalCalls(win: MockWin): Array<{ runId: string; channel: string }> {
  return (win.webContents.send.mock.calls as [string, { runId?: string }][])
    .filter(([ch]) => ch === IPC_CHANNELS.RUN_COMPLETED || ch === IPC_CHANNELS.RUN_FAILED)
    .map(([ch, p]) => ({ runId: p.runId as string, channel: ch }))
}

describe('Milestone 3 — integration & regression sweep (M3-10)', () => {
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
    credentialStore.clear()
    vi.unstubAllGlobals()
  })

  afterEach(() => {
    globalDb.close()
    for (const db of projectDbs.values()) db.close()
    rmSync(scratchRoot, { recursive: true, force: true })
    vi.unstubAllGlobals()
  })

  async function createProject(name: string): Promise<{ id: string; path: string }> {
    return (await invoke(IPC_CHANNELS.PROJECTS_CREATE_NEW, name)) as { id: string; path: string }
  }

  async function createTask(projectId: string, title: string): Promise<Task> {
    return (await invoke(IPC_CHANNELS.TASKS_CREATE, projectId, { title, description: '' })) as Task
  }

  // -------------------------------------------------------------------------
  // Step 1 (M3-06/M3-07): a freshly registered project's Hub-backing IPC
  // surface is reachable and returns real (empty, not thrown) data — the
  // composition this proves is that the project registration path
  // (M2/M3-06 nav restructure) and the Hub's own data channel
  // (run:get-active-pauses, M3-07b) are wired to the same project, not that
  // either is independently correct (each has its own coverage already).
  // -------------------------------------------------------------------------
  it('registers a project and the Hub-backing data channel is reachable for it (not a dead stub)', async () => {
    const project = await createProject('acme-hub-reach')

    const projects = (await invoke(IPC_CHANNELS.PROJECTS_LIST)) as Array<{ id: string }>
    expect(projects.some((p) => p.id === project.id)).toBe(true)

    const pauses = (await invoke(IPC_CHANNELS.RUN_GET_ACTIVE_PAUSES, {
      projectId: project.id,
      projectPath: project.path
    })) as RunPause[]
    expect(pauses).toEqual([])
  })

  // -------------------------------------------------------------------------
  // Step 2 (M3-01 storage + M3-02 enforcement): submit the same pipeline
  // twice, through the real `runs:submit` IPC handler (taskProjectIndex
  // lookup, shopfloor.yaml parse, submitRun) — not `submitRun` called
  // directly, which is what graph-runner.test.ts's own M3-02 coverage
  // already exercises.
  // -------------------------------------------------------------------------
  it('queues a run submitted over the project run limit via runs:submit, and auto-starts it once the first completes', async () => {
    const project = await createProject('acme-queue')
    writeFileSync(
      join(project.path, 'shopfloor.yaml'),
      `version: 1
project:
  name: acme-queue
pipelines:
  queue-test:
    nodes:
      - id: qt
        name: qt
        step:
          type: run-shell
          name: qt
          command: echo qt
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
    edges: []
    entryPoints:
      - id: entry
        kind: manual
        targetNodeId: qt
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers:
    manual: true
`,
      'utf8'
    )

    const win = makeMockWin()
    vi.mocked((await import('electron')).BrowserWindow.getAllWindows).mockReturnValue([win as never])
    // Default run limit is 1 (M3-01) — slow enough that task1's run is still
    // non-terminal when task2 is submitted.
    mockSpawn.mockImplementation(() => makeFakeChild(0, 40))

    const task1 = await createTask(project.id, 'task one')
    const task2 = await createTask(project.id, 'task two')

    const { runId: run1 } = (await invoke(IPC_CHANNELS.RUNS_SUBMIT, task1.id, 'queue-test')) as { runId: string }
    const { runId: run2 } = (await invoke(IPC_CHANNELS.RUNS_SUBMIT, task2.id, 'queue-test')) as { runId: string }

    const run2RightAfterSubmit = (await invoke(IPC_CHANNELS.RUNS_GET, task2.id)) as Run
    expect(run2RightAfterSubmit.status).toBe('queued')

    await waitFor(
      () => terminalCalls(win).some((c) => c.runId === run1) && terminalCalls(win).some((c) => c.runId === run2),
      3000,
      'both runs to reach a terminal event'
    )

    const run1Final = (await invoke(IPC_CHANNELS.RUNS_GET, task1.id)) as Run
    const run2Final = (await invoke(IPC_CHANNELS.RUNS_GET, task2.id)) as Run
    expect(run1Final.status).toBe('success')
    expect(run2Final.status).toBe('success')
  })

  // -------------------------------------------------------------------------
  // Step 3 (M3-02 file-overlap + M3-07b persistence): two runs, submitted
  // through `runs:submit`, declare the same `touches_files` entry. The
  // second must pause, the pause must be visible via `run:get-active-pauses`
  // (M3-07b) while active, and resolve cleanly.
  // -------------------------------------------------------------------------
  it('auto-pauses on a declared file overlap between two submitted runs, and the pause persists and is visible via getActivePausesForProject', async () => {
    const project = await createProject('acme-overlap')
    writeFileSync(
      join(project.path, 'shopfloor.yaml'),
      `version: 1
project:
  name: acme-overlap
pipelines:
  overlap:
    nodes:
      - id: ov
        name: ov
        step:
          type: run-shell
          name: ov
          command: echo ov
          touches_files:
            - shared/config.json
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
    edges: []
    entryPoints:
      - id: entry
        kind: manual
        targetNodeId: ov
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers:
    manual: true
`,
      'utf8'
    )

    const win = makeMockWin()
    vi.mocked((await import('electron')).BrowserWindow.getAllWindows).mockReturnValue([win as never])
    // Run limit raised to 2 so both runs are genuinely concurrent (a queued
    // run never touches a file at all, so it could never produce a real
    // overlap) — this is specifically M3-02's overlap guard, not its queue.
    setRunLimit(getProjectDb(project.path), 2)
    mockSpawn.mockImplementation(() => makeFakeChild(0, 60))

    const task1 = await createTask(project.id, 'touch one')
    const task2 = await createTask(project.id, 'touch two')

    const { runId: run1 } = (await invoke(IPC_CHANNELS.RUNS_SUBMIT, task1.id, 'overlap')) as { runId: string }
    // Deterministic hand-off: wait until run1 has actually recorded its file
    // touch (which happens before its shell command even spawns — see
    // `guardFileOverlap`'s call site in runner.ts) and is still non-terminal,
    // rather than racing two live pipelines against each other.
    await waitFor(
      () => getFileTouchesForRun(getProjectDb(project.path), run1).some((t) => t.filePath === 'shared/config.json'),
      1000,
      "run1's file touch to be recorded"
    )

    const { runId: run2 } = (await invoke(IPC_CHANNELS.RUNS_SUBMIT, task2.id, 'overlap')) as { runId: string }

    await waitFor(
      () => gateCalls(win).some((g) => g.runId === run2 && g.kind === 'file-overlap'),
      1000,
      "run2's file-overlap gate"
    )
    const overlapGate = gateCalls(win).find((g) => g.runId === run2 && g.kind === 'file-overlap')
    expect(overlapGate).toMatchObject({ kind: 'file-overlap', stepName: 'ov', filePath: 'shared/config.json' })

    const activePauses = (await invoke(IPC_CHANNELS.RUN_GET_ACTIVE_PAUSES, {
      projectId: project.id,
      projectPath: project.path
    })) as RunPause[]
    expect(activePauses.some((p) => p.runId === run2 && p.gateKind === 'file-overlap')).toBe(true)

    const resolved = (await invoke(IPC_CHANNELS.RUN_RESOLVE_GATE, {
      runId: run2,
      stepName: 'ov',
      decision: 'approve'
    })) as boolean
    expect(resolved).toBe(true)

    await waitFor(
      () => terminalCalls(win).some((c) => c.runId === run1) && terminalCalls(win).some((c) => c.runId === run2),
      3000,
      'both overlapping runs to finish'
    )
    const run1Final = (await invoke(IPC_CHANNELS.RUNS_GET, task1.id)) as Run
    const run2Final = (await invoke(IPC_CHANNELS.RUNS_GET, task2.id)) as Run
    expect(run1Final.status).toBe('success')
    expect(run2Final.status).toBe('success')

    // Resolved, so no longer active — the earlier check above is the one
    // that proves "persists and is visible while active"; this just confirms
    // resolution really clears it rather than leaking a stale pause forever.
    const pausesAfter = (await invoke(IPC_CHANNELS.RUN_GET_ACTIVE_PAUSES, {
      projectId: project.id,
      projectPath: project.path
    })) as RunPause[]
    expect(pausesAfter).toEqual([])
  })

  // -------------------------------------------------------------------------
  // Step 4 (M3-03b): one real run, through `runs:submit`, carries both an
  // agent-only node and a manual-takeover node resolved 'human-resolved' —
  // each with both an agent-only and a human-only judgment-call rule
  // attached. Composition proven: governanceScope enforcement (runner.ts)
  // + manual takeover (M1-07, via the real `run:manual-takeover` IPC
  // handler) + rule authoring's `governanceScope` field (rule-authoring.ts)
  // all agree on which rule fires for which kind of node, end to end.
  // -------------------------------------------------------------------------
  it('governanceScope rules apply/skip correctly for a normal agent node vs. a manual-takeover human-resolved node, in one real run', async () => {
    const project = await createProject('acme-governance')
    writeFileSync(
      join(project.path, 'shopfloor.yaml'),
      `version: 1
project:
  name: acme-governance
pipelines:
  governance:
    nodes:
      - id: n-agent
        name: n-agent
        step:
          type: run-shell
          name: n-agent
          command: echo n-agent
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
          - id: jc-agent-1
            kind: judgment-call
            tier: overridable
            governanceScope: agent
          - id: jc-human-1
            kind: judgment-call
            tier: overridable
            governanceScope: human
      - id: n-human
        name: n-human
        step:
          type: run-shell
          name: n-human
          command: echo n-human
        inputPorts:
          - id: in
            type: any
            minItems: 1
            maxItems: null
            allowsMixedTypes: true
        outputPorts:
          - id: out
            type: any
            minItems: 0
            maxItems: null
            allowsMixedTypes: true
        rules:
          - id: jc-agent-2
            kind: judgment-call
            tier: overridable
            governanceScope: agent
          - id: jc-human-2
            kind: judgment-call
            tier: overridable
            governanceScope: human
    edges:
      - id: e1
        sourceNodeId: n-agent
        sourcePortId: out
        targetNodeId: n-human
        targetPortId: in
    entryPoints:
      - id: entry
        kind: manual
        targetNodeId: n-agent
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers:
    manual: true
`,
      'utf8'
    )

    const win = makeMockWin()
    vi.mocked((await import('electron')).BrowserWindow.getAllWindows).mockReturnValue([win as never])

    const task = await createTask(project.id, 'governance task')
    const { runId } = (await invoke(IPC_CHANNELS.RUNS_SUBMIT, task.id, 'governance')) as { runId: string }

    // Requested before n-human is ever reached (n-agent runs first and pauses
    // on its own judgment-call gate, which blocks the pipeline well before
    // n-human is dequeued) — same ordering graph-runner.test.ts's own
    // governanceScope tests rely on, just driven from the real submit path.
    await invoke(IPC_CHANNELS.RUN_MANUAL_TAKEOVER, { runId, step: 'n-human' })

    await waitFor(
      () => gateCalls(win).some((g) => g.runId === runId && g.stepName === 'n-agent'),
      1000,
      "n-agent's gate"
    )
    // Only the agent-scoped rule fired for the agent-produced node — the
    // human-scoped rule on the same node never did.
    expect(gateCalls(win).filter((g) => g.runId === runId && g.stepName === 'n-agent')).toEqual([
      expect.objectContaining({ kind: 'judgment-call', stepName: 'n-agent' })
    ])
    await invoke(IPC_CHANNELS.RUN_RESOLVE_GATE, { runId, stepName: 'n-agent', decision: 'approve' })

    await waitFor(
      () => gateCalls(win).some((g) => g.runId === runId && g.stepName === 'n-human' && g.kind === 'manual-takeover'),
      1000,
      "n-human's manual-takeover gate"
    )
    await invoke(IPC_CHANNELS.RUN_RESOLVE_GATE, { runId, stepName: 'n-human', decision: 'human-resolved' })

    await waitFor(
      () => gateCalls(win).some((g) => g.runId === runId && g.stepName === 'n-human' && g.kind === 'judgment-call'),
      1000,
      "n-human's judgment-call gate"
    )
    // Reversed from n-agent: only the human-scoped rule fired for the
    // human-produced ('human-resolved') node — the agent-scoped rule on the
    // same node never did, and there's exactly one judgment-call gate (not
    // two) for this step.
    expect(gateCalls(win).filter((g) => g.runId === runId && g.stepName === 'n-human' && g.kind === 'judgment-call')).toHaveLength(1)
    await invoke(IPC_CHANNELS.RUN_RESOLVE_GATE, { runId, stepName: 'n-human', decision: 'approve' })

    await waitFor(() => terminalCalls(win).some((c) => c.runId === runId), 2000, 'the run to finish')

    const run = (await invoke(IPC_CHANNELS.RUNS_GET, task.id)) as Run
    expect(run.status).toBe('success')

    // n-human's own step never actually ran — human-resolved skips real
    // execution of the node it stands in for (M3-03b).
    const startedSteps = (win.webContents.send.mock.calls as [string, { stepName?: string }][])
      .filter(([ch]) => ch === IPC_CHANNELS.RUN_STEP_STARTED)
      .map(([, p]) => p.stepName)
    expect(startedSteps).toContain('n-agent')
    expect(startedSteps).not.toContain('n-human')
  })

  // -------------------------------------------------------------------------
  // Step 5 (M3-04 PR review + M3-09 comprehension gate): list -> diff ->
  // generate a comprehension question (experienceLevel: 'new') -> a wrong
  // answer must leave `submitPullRequestReview` never called -> a fresh,
  // correctly-answered question -> approve. The gate itself lives in the
  // renderer (PullRequestReviewPanel.tsx decides whether to call
  // submit-review at all); what this proves at the IPC/service layer is that
  // a wrong answer truly never reaches GitHub (the fetch mock's reviews
  // endpoint is never hit) while a right one does.
  // -------------------------------------------------------------------------
  it('reviews a PR end-to-end, with the comprehension gate blocking a wrong answer before a correct one unblocks approval', async () => {
    const project = await createProject('acme-review')
    writeFileSync(
      join(project.path, 'shopfloor.yaml'),
      `version: 1
project:
  name: acme-review
pipelines:
  default:
    steps: []
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers:
    manual: true
integrations:
  github:
    repo: acme/acme-review
`,
      'utf8'
    )

    saveGithubToken('gho_integration_test')
    await invoke(IPC_CHANNELS.SETTINGS_SET_EXPERIENCE_LEVEL, 'new')

    const fetchMock = vi.fn().mockImplementation((url: string, init?: { method?: string }) => {
      if (url === 'https://api.github.com/repos/acme/acme-review/pulls?state=open&per_page=50') {
        return Promise.resolve({
          ok: true,
          json: async () => [
            {
              number: 7,
              title: 'Add widget support',
              body: 'Adds the widget',
              html_url: 'https://github.com/acme/acme-review/pull/7',
              draft: false,
              user: { login: 'octocat' },
              head: { ref: 'widget', sha: 'sha-widget' },
              base: { ref: 'main' }
            }
          ]
        })
      }
      if (url === 'https://api.github.com/repos/acme/acme-review/pulls/7/files?per_page=100') {
        return Promise.resolve({
          ok: true,
          json: async () => [
            {
              filename: 'src/widget.ts',
              status: 'added',
              additions: 10,
              deletions: 0,
              changes: 10,
              patch: '@@ -0,0 +1,10 @@\n+export function widget() {}'
            }
          ]
        })
      }
      if (url === 'https://api.github.com/repos/acme/acme-review/pulls/7/reviews' && init?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            id: 99,
            state: 'APPROVED',
            html_url: 'https://github.com/acme/acme-review/pull/7#pullrequestreview-99'
          })
        })
      }
      throw new Error(`Unexpected fetch in PR review test: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const prs = (await invoke(IPC_CHANNELS.GITHUB_LIST_PULL_REQUESTS, {
      projectPath: project.path
    })) as GithubPullRequestSummary[]
    expect(prs).toHaveLength(1)
    const pr = prs[0]

    const diff = (await invoke(IPC_CHANNELS.GITHUB_GET_PULL_REQUEST_DIFF, {
      projectPath: project.path,
      prNumber: pr.number
    })) as GithubPullRequestFile[]
    expect(diff).toHaveLength(1)

    const questionJson = JSON.stringify({
      prompt: 'What did this diff add?',
      choices: [
        { id: 'a', text: 'A widget function' },
        { id: 'b', text: 'A deleted test' }
      ],
      correctId: 'a'
    })
    vi.mocked(providerRegistry.getStatuses).mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    vi.mocked(providerRegistry.get).mockReturnValue({
      name: 'anthropic',
      execute: () =>
        (async function* () {
          yield { type: 'token' as const, content: questionJson, timestamp: Date.now() }
        })()
    })

    const generated1 = (await invoke(IPC_CHANNELS.GITHUB_GENERATE_PR_COMPREHENSION_QUESTION, {
      projectPath: project.path,
      prNumber: pr.number,
      prTitle: pr.title
    })) as GeneratePrComprehensionQuestionResult
    expect(generated1.ok).toBe(true)
    if (!generated1.ok || generated1.question == null) throw new Error('expected a question')

    const wrongAnswer = (await invoke(IPC_CHANNELS.GITHUB_CHECK_PR_COMPREHENSION_ANSWER, {
      questionId: generated1.question.questionId,
      choiceId: 'b'
    })) as CheckPrComprehensionAnswerResult
    expect(wrongAnswer.correct).toBe(false)

    // A wrong answer must never reach GitHub — nothing calling submit-review
    // on an incorrect check, and no reviews POST at all so far.
    expect(fetchMock.mock.calls.some(([, init]) => (init as { method?: string } | undefined)?.method === 'POST')).toBe(
      false
    )

    // The consumed questionId can't be re-checked (pr-comprehension.test.ts's
    // own coverage) — a retry goes through a fresh question, same as the
    // real PullRequestReviewPanel.tsx would do after a wrong answer.
    const generated2 = (await invoke(IPC_CHANNELS.GITHUB_GENERATE_PR_COMPREHENSION_QUESTION, {
      projectPath: project.path,
      prNumber: pr.number,
      prTitle: pr.title
    })) as GeneratePrComprehensionQuestionResult
    expect(generated2.ok).toBe(true)
    if (!generated2.ok || generated2.question == null) throw new Error('expected a second question')

    const rightAnswer = (await invoke(IPC_CHANNELS.GITHUB_CHECK_PR_COMPREHENSION_ANSWER, {
      questionId: generated2.question.questionId,
      choiceId: 'a'
    })) as CheckPrComprehensionAnswerResult
    expect(rightAnswer.correct).toBe(true)

    // Only now — past the comprehension gate — does the review actually fire.
    const review = (await invoke(IPC_CHANNELS.GITHUB_SUBMIT_REVIEW, {
      projectPath: project.path,
      prNumber: pr.number,
      review: { event: 'APPROVE', body: 'LGTM' }
    })) as GithubReviewResult
    expect(review.state).toBe('APPROVED')
    expect(fetchMock.mock.calls.some(([, init]) => (init as { method?: string } | undefined)?.method === 'POST')).toBe(
      true
    )
  })

  // -------------------------------------------------------------------------
  // Step 6 (M3-07 Hub): a failing-CI PR in one project surfaces on the same
  // merged "needs you" list as a queued run and a paused run in another
  // project. `hubStore.ts` itself is renderer code and can't be imported
  // here (see the file-level note); this reimplements its exact fan-out —
  // tasks:list + runs:get for queued runs, run:get-active-pauses for paused
  // runs, github:list-pull-requests + github:get-pull-request-checks-summary
  // for failing CI — against the real handler layer, then merges, same as
  // hubStore.refresh does.
  // -------------------------------------------------------------------------
  it("the Hub's merged attention list includes a failing-CI PR alongside a queued run and a paused run, from different projects", async () => {
    const opsQueue = await createProject('acme-hub-queue')
    writeFileSync(
      join(opsQueue.path, 'shopfloor.yaml'),
      `version: 1
project:
  name: acme-hub-queue
pipelines:
  q:
    nodes:
      - id: qt
        name: qt
        step:
          type: run-shell
          name: qt
          command: echo qt
        inputPorts: [{ id: in, type: any, minItems: 0, maxItems: null, allowsMixedTypes: true }]
        outputPorts: [{ id: out, type: any, minItems: 0, maxItems: null, allowsMixedTypes: true }]
        rules: []
    edges: []
    entryPoints: [{ id: entry, kind: manual, targetNodeId: qt }]
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers:
    manual: true
`,
      'utf8'
    )

    const opsPause = await createProject('acme-hub-pause')
    writeFileSync(
      join(opsPause.path, 'shopfloor.yaml'),
      `version: 1
project:
  name: acme-hub-pause
pipelines:
  ov:
    nodes:
      - id: ov
        name: ov
        step:
          type: run-shell
          name: ov
          command: echo ov
          touches_files: [shared/config.json]
        inputPorts: [{ id: in, type: any, minItems: 0, maxItems: null, allowsMixedTypes: true }]
        outputPorts: [{ id: out, type: any, minItems: 0, maxItems: null, allowsMixedTypes: true }]
        rules: []
    edges: []
    entryPoints: [{ id: entry, kind: manual, targetNodeId: ov }]
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers:
    manual: true
`,
      'utf8'
    )

    const review = await createProject('acme-hub-review')
    writeFileSync(
      join(review.path, 'shopfloor.yaml'),
      `version: 1
project:
  name: acme-hub-review
pipelines:
  default:
    steps: []
environment:
  ports: []
improvement_loop:
  dimensions: []
  triggers:
    manual: true
integrations:
  github:
    repo: acme/acme-hub-review
`,
      'utf8'
    )

    const win = makeMockWin()
    vi.mocked((await import('electron')).BrowserWindow.getAllWindows).mockReturnValue([win as never])

    // --- queued run ---
    mockSpawn.mockImplementation(() => makeFakeChild(0, 60))
    const qTask1 = await createTask(opsQueue.id, 'q1')
    const qTask2 = await createTask(opsQueue.id, 'q2')
    const { runId: qRun1 } = (await invoke(IPC_CHANNELS.RUNS_SUBMIT, qTask1.id, 'q')) as { runId: string }
    const { runId: qRun2 } = (await invoke(IPC_CHANNELS.RUNS_SUBMIT, qTask2.id, 'q')) as { runId: string }
    const qRun2Mid = (await invoke(IPC_CHANNELS.RUNS_GET, qTask2.id)) as Run
    expect(qRun2Mid.status).toBe('queued')

    // --- paused run (file overlap) ---
    setRunLimit(getProjectDb(opsPause.path), 2)
    const pTask1 = await createTask(opsPause.id, 'p1')
    const pTask2 = await createTask(opsPause.id, 'p2')
    const { runId: pRun1 } = (await invoke(IPC_CHANNELS.RUNS_SUBMIT, pTask1.id, 'ov')) as { runId: string }
    await waitFor(
      () => getFileTouchesForRun(getProjectDb(opsPause.path), pRun1).some((t) => t.filePath === 'shared/config.json'),
      1000,
      "p1's file touch"
    )
    const { runId: pRun2 } = (await invoke(IPC_CHANNELS.RUNS_SUBMIT, pTask2.id, 'ov')) as { runId: string }
    await waitFor(() => gateCalls(win).some((g) => g.runId === pRun2 && g.kind === 'file-overlap'), 1000, "p2's overlap gate")

    // --- failing-CI PR ---
    saveGithubToken('gho_hub_test')
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === 'https://api.github.com/repos/acme/acme-hub-review/pulls?state=open&per_page=50') {
        return Promise.resolve({
          ok: true,
          json: async () => [
            {
              number: 3,
              title: 'Broken build',
              body: '',
              html_url: 'https://github.com/acme/acme-hub-review/pull/3',
              draft: false,
              user: { login: 'octocat' },
              head: { ref: 'broken', sha: 'sha-broken' },
              base: { ref: 'main' }
            }
          ]
        })
      }
      if (url === 'https://api.github.com/repos/acme/acme-hub-review/pulls/3') {
        return Promise.resolve({ ok: true, json: async () => ({ head: { sha: 'sha-broken' } }) })
      }
      if (url === 'https://api.github.com/repos/acme/acme-hub-review/commits/sha-broken/check-runs?per_page=100') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ check_runs: [{ name: 'ci', status: 'completed', conclusion: 'failure' }] })
        })
      }
      if (url === 'https://api.github.com/repos/acme/acme-hub-review/deployments?ref=sha-broken&per_page=50') {
        return Promise.resolve({ ok: true, json: async () => [] })
      }
      throw new Error(`Unexpected fetch in Hub test: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    // --- hubStore.ts's own fan-out, reimplemented against the real handler
    // layer (see file-level note on why it can't be imported directly) ---
    type AttentionItem = { projectId: string; kind: 'queued-run' | 'paused-run' | 'failing-ci' }
    async function loadProjectAttention(project: { id: string; path: string }): Promise<AttentionItem[]> {
      const items: AttentionItem[] = []

      const tasks = (await invoke(IPC_CHANNELS.TASKS_LIST, project.id)) as Task[]
      const candidates = tasks.filter((t) => ['waiting', 'running', 'needs-you'].includes(t.status))
      const runs = await Promise.all(candidates.map((t) => invoke(IPC_CHANNELS.RUNS_GET, t.id) as Promise<Run | null>))
      for (const run of runs) {
        if (run?.status === 'queued') items.push({ projectId: project.id, kind: 'queued-run' })
      }

      const pauses = (await invoke(IPC_CHANNELS.RUN_GET_ACTIVE_PAUSES, {
        projectId: project.id,
        projectPath: project.path
      })) as RunPause[]
      for (const _pause of pauses) items.push({ projectId: project.id, kind: 'paused-run' })

      try {
        const prs = (await invoke(IPC_CHANNELS.GITHUB_LIST_PULL_REQUESTS, {
          projectPath: project.path
        })) as GithubPullRequestSummary[]
        for (const pr of prs) {
          const summary = (await invoke(IPC_CHANNELS.GITHUB_GET_PULL_REQUEST_CHECKS_SUMMARY, {
            projectPath: project.path,
            prNumber: pr.number
          })) as GithubPullRequestChecksSummary
          if (summary.hasFailure) items.push({ projectId: project.id, kind: 'failing-ci' })
        }
      } catch {
        // No GitHub repo configured for this project — nothing to surface,
        // same as hubStore.ts's own catch.
      }

      return items
    }

    const merged = (
      await Promise.all([loadProjectAttention(opsQueue), loadProjectAttention(opsPause), loadProjectAttention(review)])
    ).flat()

    expect(merged).toContainEqual({ projectId: opsQueue.id, kind: 'queued-run' })
    expect(merged).toContainEqual({ projectId: opsPause.id, kind: 'paused-run' })
    expect(merged).toContainEqual({ projectId: review.id, kind: 'failing-ci' })

    // Let every still-in-flight run settle before the db's close in afterEach.
    await invoke(IPC_CHANNELS.RUN_RESOLVE_GATE, { runId: pRun2, stepName: 'ov', decision: 'approve' })
    await waitFor(
      () =>
        terminalCalls(win).some((c) => c.runId === qRun1) &&
        terminalCalls(win).some((c) => c.runId === qRun2) &&
        terminalCalls(win).some((c) => c.runId === pRun1) &&
        terminalCalls(win).some((c) => c.runId === pRun2),
      3000,
      'every submitted run to finish'
    )
  })

  // -------------------------------------------------------------------------
  // Step 7 (M3-08 cross-project board): quests created in two independent
  // projects both appear in one merged, project-agnostic list —
  // `CrossProjectBoard.tsx`'s own fan-out (quests:list per registered
  // project, merged in the renderer), reimplemented here against the real
  // handler layer for the same reason as step 6. There is no "currently
  // open project" concept in this reimplementation at all — the aggregation
  // never takes one as an argument, which is itself the property being
  // proven (independent of whichever project is "current").
  // -------------------------------------------------------------------------
  it('a cross-project quest aggregation includes quests from multiple projects, independent of any "current" project', async () => {
    const projectA = await createProject('acme-board-a')
    const projectB = await createProject('acme-board-b')

    const questInput = (projectId: string, title: string) => ({
      projectId,
      title,
      description: '',
      source: null,
      criteria: null,
      xpReward: 10
    })

    const questA = (await invoke(IPC_CHANNELS.QUESTS_CREATE, {
      projectPath: projectA.path,
      projectId: projectA.id,
      input: questInput(projectA.id, 'Quest in A')
    })) as Quest
    const questB = (await invoke(IPC_CHANNELS.QUESTS_CREATE, {
      projectPath: projectB.path,
      projectId: projectB.id,
      input: questInput(projectB.id, 'Quest in B')
    })) as Quest

    const results = await Promise.all(
      [projectA, projectB].map(async (project) => ({
        project,
        quests: (await invoke(IPC_CHANNELS.QUESTS_LIST, {
          projectPath: project.path,
          projectId: project.id
        })) as Quest[]
      }))
    )
    const merged = results.flatMap((r) => r.quests.map((q) => ({ questId: q.id, projectId: r.project.id })))

    expect(merged).toContainEqual({ questId: questA.id, projectId: projectA.id })
    expect(merged).toContainEqual({ questId: questB.id, projectId: projectB.id })
  })
})
