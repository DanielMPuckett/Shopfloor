import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import type { BrowserWindow } from 'electron'
import { getDatabase } from '../db/database'
import { AutomaticStarts, listAutomaticStarts, setAutomaticStartOn } from '../pipeline/automatic-starts'
import type { SubmitRunParams } from '../pipeline/runner'

// Real git and a real file watcher. Only the run itself is a stand-in.

const { submitRun } = vi.hoisted(() => ({ submitRun: vi.fn() }))
vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))
vi.mock('../pipeline/runner', () => ({ submitRun }))

let root: string
let db: Database.Database
let globalDb: Database.Database
let starts: AutomaticStarts
let now: number

const git = (...args: string[]): string => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
const submitted = (): SubmitRunParams[] => submitRun.mock.calls.map(([params]) => params as SubmitRunParams)
const problem = (): string | null => listAutomaticStarts(db)[0].problem

/** Looks as often as the app does in this many seconds. */
async function pass(seconds: number): Promise<void> {
  for (const end = now + seconds * 1000; now < end; ) {
    now += 5000
    await starts.check(now)
  }
}

function commit(message: string): void {
  git('commit', '-q', '--allow-empty', '-m', message)
}

/** Pipelines with one step each, and what starts them. */
function writeYaml(pipelines: Record<string, string>): void {
  const text = Object.entries(pipelines)
    .map(
      ([name, entry]) => `  ${name}:
    nodes: [{ id: a, name: a, step: { type: custom, name: a, exec: echo }, inputPorts: [], outputPorts: [], rules: [] }]
    edges: []
    entryPoints: [{ id: ${name}-start, targetNodeId: a, ${entry} }]
`
    )
    .join('')
  writeFileSync(join(root, 'shopfloor.yaml'), `version: 1\nproject: { name: test }\npipelines:\n${text}`)
}

async function turnOn(pipelines: Record<string, string>): Promise<void> {
  writeYaml(pipelines)
  for (const [name, entry] of Object.entries(pipelines)) {
    if (entry.includes('kind: event')) setAutomaticStartOn(db, name, `${name}-start`, true)
  }
  await pass(5)
}

/** A run in the database, as the runner would leave it. */
function addRun(id: string, pipeline: string, status: string, startChain: string[] = [], stopped = 0): void {
  db.prepare("INSERT INTO tasks (id, project_id, title, status, created_at, updated_at) VALUES (?, 'p', ?, 'pending', 0, 0)").run(id, `Task ${id}`)
  db.prepare(
    'INSERT INTO runs (id, task_id, status, pipeline_name, launch_params, completed_at, stopped) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, id, status, pipeline, JSON.stringify({ startChain }), status === 'running' ? null : now + 1, stopped)
}

beforeEach(() => {
  submitRun.mockReset().mockResolvedValue({ runId: 'r' })
  now = Date.now()
  // The watcher reports real paths, and macOS keeps its temporary folder behind a link.
  root = realpathSync(mkdtempSync(join(tmpdir(), 'shopfloor-events-')))
  mkdirSync(join(root, '.shopfloor'))
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.com')
  writeFileSync(join(root, '.gitignore'), '.shopfloor/\ndist/\n')
  git('add', '-A')
  commit('start')
  globalDb = getDatabase(':memory:', 'global')
  db = getDatabase(join(root, '.shopfloor', 'state.db'), 'project')
  for (const database of [globalDb, db]) {
    database.prepare("INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p', 'test', ?, 0, 0)").run(root)
  }
  starts = new AutomaticStarts({ globalDb, getProjectDb: () => db, getWindow: () => ({}) as BrowserWindow })
})

afterEach(() => {
  starts.end()
  globalDb.close()
  db.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 5 })
})

// Starting git takes long on Windows, and a test that times out would go on during the next ones.
describe('a new commit', { timeout: 60_000 }, () => {
  const pipelines = { check: 'kind: event, event: commit' }

  it('starts one run, also for several commits', async () => {
    await turnOn(pipelines)
    commit('one')
    commit('two')
    await pass(5)
    commit('three')
    await pass(20)
    expect(submitted()).toHaveLength(1)
    expect(submitted()[0]).toMatchObject({
      pipelineName: 'check',
      entryPointId: 'check-start',
      startedBy: `a new commit, ${git('rev-parse', '--short', 'HEAD')} three`,
      startChain: ['p/check/check-start']
    })
    expect(submitted()[0].uncommitted).toBeUndefined()

    commit('four')
    await pass(20)
    expect(submitted()).toHaveLength(2)
  })

  it('is not another branch, an older commit, or a commit on a run’s own branch', async () => {
    commit('one')
    git('branch', 'other')
    commit('two')
    await turnOn(pipelines)
    git('checkout', '-q', 'other')
    await pass(10)
    git('checkout', '-q', 'main')
    await pass(10)
    git('reset', '-q', '--hard', 'HEAD~1')
    await pass(10)
    git('worktree', 'add', '-q', join(root, '.shopfloor', 'worktrees', 'r'), '-b', 'run')
    execFileSync('git', ['-C', join(root, '.shopfloor', 'worktrees', 'r'), 'commit', '-q', '--allow-empty', '-m', 'x'])
    await pass(10)
    expect(submitted()).toEqual([])
  })

  it('counts only once the start is turned on', async () => {
    writeYaml(pipelines)
    await pass(5)
    commit('one')
    await pass(10)
    setAutomaticStartOn(db, 'check', 'check-start', true)
    await pass(10)
    expect(submitted()).toEqual([])
  })

  it('stops a pipeline that commits to its own project', async () => {
    await turnOn(pipelines)
    let runs = 0
    submitRun.mockImplementation(async ({ startChain }: SubmitRunParams) => {
      addRun(`own-${++runs}`, 'check', 'running', startChain)
      commit(`by run ${runs}`)
      return { runId: '' }
    })
    commit('by a person')
    await pass(60)
    expect(runs).toBe(4)
    expect(problem()).toContain('3 times in a row')

    // Someone else's commit, with no run going, works again.
    db.prepare("UPDATE runs SET status = 'success', completed_at = 1").run()
    submitRun.mockResolvedValue({ runId: 'r' })
    commit('by a person again')
    await pass(20)
    expect(submitRun).toHaveBeenCalledTimes(5)
    expect(problem()).toBeNull()
  })
})

describe('a finished run', () => {
  it('starts the pipelines that wait for it', async () => {
    await turnOn({
      build: 'kind: manual',
      any: 'kind: event, event: run',
      after: 'kind: event, event: run, pipeline: build, result: success',
      rescue: 'kind: event, event: run, pipeline: build, result: failed'
    })
    addRun('1', 'build', 'running')
    await pass(10)
    expect(submitted()).toEqual([])

    db.prepare("UPDATE runs SET status = 'success', completed_at = ? WHERE id = '1'").run(now + 1)
    await pass(10)
    expect(submitted().map((s) => s.pipelineName).sort()).toEqual(['after', 'any'])
    expect(submitted()[0].startedBy).toBe('the pipeline build, which finished: Task 1')

    submitRun.mockClear()
    addRun('2', 'build', 'failed')
    await pass(10)
    expect(submitted().map((s) => s.pipelineName).sort()).toEqual(['any', 'rescue'])
  })

  it('does not count when a person stopped it, or when it is the pipeline’s own', async () => {
    await turnOn({ build: 'kind: manual', any: 'kind: event, event: run' })
    addRun('1', 'build', 'failed', [], 1)
    addRun('2', 'any', 'success')
    await pass(10)
    expect(submitted()).toEqual([])
  })

  it('cannot go round in a circle', async () => {
    await turnOn({ a: 'kind: event, event: run, pipeline: b', b: 'kind: event, event: run, pipeline: a' })
    let runs = 0
    submitRun.mockImplementation(async ({ pipelineName, startChain }: SubmitRunParams) => {
      addRun(`run-${++runs}`, pipelineName, 'success', startChain)
      return { runId: '' }
    })
    addRun('first', 'a', 'success')
    await pass(100)
    // a (by a person), b, a, and there it ends.
    expect(submitted().map((s) => s.pipelineName)).toEqual(['b', 'a'])
  })
})

describe('a changed file', { timeout: 60_000 }, () => {
  /** The watcher needs real time to see a change. */
  const seen = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 1200))

  async function watching(entry: string): Promise<void> {
    await turnOn({ check: entry })
    await seen()
    await seen()
    now = Date.now()
  }

  it('starts one run for several changes, on the files as they are', async () => {
    mkdirSync(join(root, 'src'))
    await watching('kind: event, event: file, files: "src/**/*.ts"')
    writeFileSync(join(root, 'readme.md'), 'x')
    writeFileSync(join(root, 'src', 'a.ts'), 'x')
    await seen()
    writeFileSync(join(root, 'src', 'b.ts'), 'x')
    await seen()
    await pass(20)
    expect(submitted()).toHaveLength(1)
    expect(submitted()[0]).toMatchObject({ startedBy: 'a change to src/a.ts and 1 more', uncommitted: true })
    await pass(20)
    expect(submitted()).toHaveLength(1)
  })

  it('ignores what git ignores, and Shopfloor’s own files', async () => {
    mkdirSync(join(root, 'dist'))
    await watching('kind: event, event: file')
    writeFileSync(join(root, 'dist', 'out.js'), 'x')
    writeFileSync(join(root, '.shopfloor', 'x'), 'x')
    writeYaml({ check: 'kind: event, event: file', other: 'kind: manual' })
    commit('x')
    await seen()
    await pass(20)
    expect(submitted()).toEqual([])
  })
})
