import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import type { BrowserWindow } from 'electron'
import type { PortItem } from '../../shared/pipeline-types'
import { defined } from '../../shared/testing/defined'

// ---------------------------------------------------------------------------
// A "session" here is a fresh copy of the app's modules plus newly opened
// database files — what an app restart really changes. Runs go through the
// real submitRun/executePipeline and a real shopfloor.yaml; only the model
// provider, the git worktree and the branch output are stand-ins. The
// provider never finishes a step until `release`d, so a run stays 'running'.
// ---------------------------------------------------------------------------

const { mockExecute } = vi.hoisted(() => ({ mockExecute: vi.fn() }))

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))
vi.mock('../worktree/manager', () => ({
  createWorktree: vi.fn(async () => ({
    session: { id: 'ws', portAssignments: {} },
    path: '/tmp/wt',
    branch: 'shopfloor/run-x',
    cleanup: async (): Promise<void> => undefined
  }))
}))
vi.mock('../providers/registry', () => ({
  providerRegistry: { get: vi.fn(() => ({ name: 'ollama', execute: mockExecute })) }
}))
vi.mock('child_process', () => ({ spawn: vi.fn(), execFile: vi.fn() }))
vi.mock('../output/branch-output', () => ({
  hasChanges: vi.fn(async () => true),
  saveUnfinishedWork: vi.fn(async () => false),
  writeBranchOutput: vi.fn(async () => ({ mode: 'local', branchName: 'b', branchUrl: null, prUrl: null }))
}))

const YAML = `version: 1
project:
  name: test
  output:
    mode: local
pipelines:
  default:
    steps:
      - type: invoke-model
        name: default-step
        model: ollama/authored
  graph:
    nodes:
      - id: first
        name: first
        step: { type: invoke-model, name: first, model: ollama/authored }
        inputPorts: [{ id: in, type: any, minItems: 0 }]
        outputPorts: [{ id: out, type: any, minItems: 0 }]
        rules: []
      - id: second
        name: second
        step: { type: invoke-model, name: second, model: ollama/authored }
        inputPorts: [{ id: in, type: any, minItems: 0 }]
        outputPorts: [{ id: out, type: any, minItems: 0 }]
        rules: []
    edges: []
    entryPoints:
      - { id: ep-second, kind: manual, targetNodeId: second }
`

interface Call {
  task: string
  step: string
  model: string | undefined
  input: string | undefined
}

let calls: Call[]
let releasers: Map<string, () => void>
let root: string
let open: Database.Database[]
const win = { webContents: { send: vi.fn() } } as unknown as BrowserWindow

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'shopfloor-recovery-'))
  calls = []
  releasers = new Map()
  open = []
  mockExecute.mockReset().mockImplementation((step: { name: string; model?: string }, ctx: { taskTitle: string; inputText?: string }) =>
    (async function* () {
      calls.push({ task: ctx.taskTitle, step: step.name, model: step.model, input: ctx.inputText })
      await new Promise<void>((resolve) => releasers.set(ctx.taskTitle, resolve))
      yield { type: 'token' as const, content: 'done' }
    })()
  )
})

afterEach(() => {
  for (const db of open) db.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  vi.restoreAllMocks()
})

interface Session {
  globalDb: Database.Database
  projectDb: (path: string) => Database.Database
  runner: typeof import('../pipeline/runner')
  concurrency: typeof import('../pipeline/run-concurrency-service')
  recover: () => void
}

/** Ends the previous session (if any) and starts a new one on the same files. */
async function startSession(): Promise<Session> {
  for (const db of open) db.close()
  open = []
  calls = []
  releasers = new Map()
  vi.resetModules()
  const { getDatabase } = await import('../db/database')
  const runner = await import('../pipeline/runner')
  const concurrency = await import('../pipeline/run-concurrency-service')
  const { recoverRunsAfterRestart } = await import('../pipeline/run-recovery')

  const track = (db: Database.Database): Database.Database => {
    open.push(db)
    return db
  }
  const globalDb = track(getDatabase(join(root, 'global.db'), 'global'))
  const cache = new Map<string, Database.Database>()
  const projectDb = (path: string): Database.Database => {
    const cached = cache.get(path)
    if (cached != null) return cached
    const db = track(getDatabase(join(path, '.shopfloor', 'state.db'), 'project'))
    cache.set(path, db)
    return db
  }
  return {
    globalDb,
    projectDb,
    runner,
    concurrency,
    recover: () => recoverRunsAfterRestart({ globalDb, getProjectDb: projectDb, win })
  }
}

interface TestProject {
  id: string
  path: string
}

function addProject(session: Session, name: string): TestProject {
  const project = { id: `id-${name}`, path: join(root, name) }
  mkdirSync(project.path)
  writeFileSync(join(project.path, 'shopfloor.yaml'), YAML)
  for (const db of [session.globalDb, session.projectDb(project.path)]) {
    db.prepare('INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, 0, 0)').run(
      project.id,
      name,
      project.path
    )
  }
  return project
}

/** Submits a run whose task is titled `title`, and returns its id. */
async function submit(
  session: Session,
  project: TestProject,
  title: string,
  options: {
    pipelineName?: string
    entryPointId?: string
    modelOverride?: string
    isEvaluation?: boolean
    inputItems?: PortItem[]
  } = {}
): Promise<string> {
  const { parseShopfloorYaml } = await import('../yaml/parser')
  const db = session.projectDb(project.path)
  const taskId = crypto.randomUUID()
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at, is_evaluation)
     VALUES (?, ?, ?, '', 'pending', 0, 0, ?)`
  ).run(taskId, project.id, title, options.isEvaluation === true ? 1 : 0)
  const { runId } = await session.runner.submitRun({
    db,
    globalDb: session.globalDb,
    win,
    projectId: project.id,
    projectPath: project.path,
    taskId,
    config: defined(parseShopfloorYaml(YAML).config),
    pipelineName: 'default',
    ...options
  })
  return runId
}

function getRun(
  session: Session,
  project: TestProject,
  runId: string
): { status: string; error: string | null; completed_at: number | null } {
  return session
    .projectDb(project.path)
    .prepare('SELECT status, error, completed_at FROM runs WHERE id = ?')
    .get(runId) as { status: string; error: string | null; completed_at: number | null }
}

const startedTasks = (): string[] => calls.map((c) => c.task)

async function waitForStarted(...tasks: string[]): Promise<void> {
  await vi.waitFor(() => expect(startedTasks()).toEqual(tasks))
}

async function finish(task: string): Promise<void> {
  await vi.waitFor(() => expect(releasers.has(task)).toBe(true))
  defined(releasers.get(task))()
}

describe('recoverRunsAfterRestart', () => {
  it('fails the interrupted run, then starts the queued ones oldest first within a limit of 1', async () => {
    let s = await startSession()
    const p = addProject(s, 'p')
    const stale = await submit(s, p, 'stale')
    const q1 = await submit(s, p, 'q1')
    const q2 = await submit(s, p, 'q2')
    await waitForStarted('stale')
    expect(getRun(s, p, q1).status).toBe('queued')

    s = await startSession()
    s.recover()

    expect(getRun(s, p, stale)).toMatchObject({
      status: 'failed',
      error: expect.stringMatching(/interrupted/i) as string,
      // The stop time is unknown, so it must not show up as run duration.
      completed_at: null
    })
    await waitForStarted('q1')
    expect(getRun(s, p, q1).status).toBe('running')
    expect(getRun(s, p, q2).status).toBe('queued')

    // A run submitted now waits behind the recovered queue.
    const fresh = await submit(s, p, 'fresh')
    expect(getRun(s, p, fresh).status).toBe('queued')

    await finish('q1')
    await waitForStarted('q1', 'q2')
    await finish('q2')
    await waitForStarted('q1', 'q2', 'fresh')
  })

  it('fills every free slot when the limit is 2', async () => {
    let s = await startSession()
    const p = addProject(s, 'p')
    s.concurrency.setRunLimit(s.projectDb(p.path), 2)
    await submit(s, p, 'stale1')
    await submit(s, p, 'stale2')
    await submit(s, p, 'q1')
    await submit(s, p, 'q2')
    const q3 = await submit(s, p, 'q3')

    s = await startSession()
    s.recover()

    await waitForStarted('q1', 'q2')
    expect(getRun(s, p, q3).status).toBe('queued')
  })

  it('recovers a run left pending', async () => {
    let s = await startSession()
    const p = addProject(s, 'p')
    const run = await submit(s, p, 'stale')
    s.projectDb(p.path).prepare(`UPDATE runs SET status = 'pending' WHERE id = ?`).run(run)

    s = await startSession()
    s.recover()
    expect(getRun(s, p, run).status).toBe('failed')
  })

  it('relaunches with the same pipeline, entry point, model override and items', async () => {
    let s = await startSession()
    const p = addProject(s, 'p')
    await submit(s, p, 'stale')
    await submit(s, p, 'q', {
      pipelineName: 'graph',
      entryPointId: 'ep-second',
      modelOverride: 'ollama/override',
      inputItems: [{ type: 'finding', value: { place: 'U3' } }]
    })

    s = await startSession()
    s.recover()
    await vi.waitFor(() => expect(calls).toMatchObject([{ task: 'q', step: 'second', model: 'ollama/override' }]))
    expect(calls[0].input).toContain('"place": "U3"')
  })

  it('closes the open pause, step and worktree session of an interrupted run, without a decision', async () => {
    let s = await startSession()
    const p = addProject(s, 'p')
    const run = await submit(s, p, 'stale')
    await waitForStarted('stale')
    let db = s.projectDb(p.path)
    s.concurrency.recordPauseStart(db, run, 'default-step', 'human-gate')
    db.prepare(
      `INSERT INTO worktree_sessions (id, run_id, project_id, path, branch, port_assignments, status, started_at)
       VALUES ('ws', ?, ?, '/kept/worktree', 'b', '{}', 'active', 0)`
    ).run(run, p.id)

    s = await startSession()
    s.recover()
    db = s.projectDb(p.path)

    expect(s.concurrency.getActivePausesForProject(db, p.id)).toEqual([])
    expect(db.prepare('SELECT decision, resolved_at FROM run_pauses').get()).toEqual({
      decision: null,
      resolved_at: expect.any(Number) as number
    })
    expect(db.prepare('SELECT status FROM wave_steps').get()).toEqual({ status: 'failed' })
    expect(db.prepare('SELECT status FROM worktree_sessions').get()).toEqual({ status: 'failed' })
    expect(getRun(s, p, run).error).toContain('/kept/worktree')
  })

  it('fails runs that cannot be relaunched, without blocking the runs behind them', async () => {
    let s = await startSession()
    const p = addProject(s, 'p')
    await submit(s, p, 'stale')
    const evaluation = await submit(s, p, 'evaluation', { isEvaluation: true })
    const oldRow = await submit(s, p, 'old-row')
    const removedPipeline = await submit(s, p, 'removed-pipeline', { pipelineName: 'gone' })
    const removedEntry = await submit(s, p, 'removed-entry', { pipelineName: 'graph', entryPointId: 'gone' })
    await submit(s, p, 'good')
    s.projectDb(p.path).prepare('UPDATE runs SET launch_params = NULL WHERE id = ?').run(oldRow)

    s = await startSession()
    s.recover()

    await waitForStarted('good')
    for (const [runId, message] of [
      [evaluation, /evaluation/],
      [oldRow, /settings were not saved/],
      [removedPipeline, /pipeline "gone"/],
      [removedEntry, /entry point "gone"/]
    ] as const) {
      expect(getRun(s, p, runId)).toMatchObject({ status: 'failed', error: expect.stringMatching(message) as string })
    }
  })

  it.each([
    ['missing', null, /could not be read/],
    ['invalid', 'version: [', /is invalid/]
  ])('fails queued runs when shopfloor.yaml is %s, and frees the project', async (_name, yaml, message) => {
    let s = await startSession()
    const p = addProject(s, 'p')
    await submit(s, p, 'stale')
    const queued = await submit(s, p, 'q')
    const yamlPath = join(p.path, 'shopfloor.yaml')
    if (yaml == null) rmSync(yamlPath)
    else writeFileSync(yamlPath, yaml)

    s = await startSession()
    s.recover()
    expect(getRun(s, p, queued)).toMatchObject({ status: 'failed', error: expect.stringMatching(message) as string })

    await submit(s, p, 'next')
    await waitForStarted('next')
  })

  it('keeps going when one project is gone or unreadable, and does not recreate a missing folder', async () => {
    let s = await startSession()
    const gone = addProject(s, 'a-gone')
    const corrupt = addProject(s, 'b-corrupt')
    const ok = addProject(s, 'c-ok')
    await submit(s, ok, 'stale')
    await submit(s, ok, 'q')
    for (const db of open) db.close()
    open = []
    rmSync(gone.path, { recursive: true })
    for (const suffix of ['', '-wal', '-shm']) rmSync(join(corrupt.path, '.shopfloor', `state.db${suffix}`), { force: true })
    writeFileSync(join(corrupt.path, '.shopfloor', 'state.db'), 'not a database, just some text that is long enough')

    s = await startSession()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    s.recover()

    await waitForStarted('q')
    expect(existsSync(gone.path)).toBe(false)
    expect(logged).toHaveBeenCalledTimes(1)
  })

  it('does nothing for an empty project, and a second call never touches runs of this session', async () => {
    let s = await startSession()
    const p = addProject(s, 'p')

    s = await startSession()
    s.recover()
    expect(calls).toEqual([])

    const live = await submit(s, p, 'live')
    await waitForStarted('live')
    s.recover()
    expect(getRun(s, p, live).status).toBe('running')
  })
})
