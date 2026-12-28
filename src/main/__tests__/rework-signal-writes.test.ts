import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import type { BrowserWindow } from 'electron'
import { IPC_CHANNELS, type StopGateKind } from '../../shared/ipc-types'
import type { ShopfloorConfig } from '../../shared/pipeline-types'

// ---------------------------------------------------------------------------
// Each rework signal, driven through the path that writes it in the app:
// executePipeline plus the real IPC handlers. rework-signals.test.ts covers
// how getHadRework reads rows; this covers that the rows get written.
// ---------------------------------------------------------------------------

type Handler = (event: unknown, ...args: unknown[]) => unknown
const { handlers, mockExecute, mockSubmitReview } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  mockExecute: vi.fn(),
  mockSubmitReview: vi.fn()
}))

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => '/tmp/test-shopfloor'), getVersion: vi.fn(() => '0.1.0') },
  ipcMain: { handle: vi.fn((channel: string, handler: Handler) => handlers.set(channel, handler)) },
  BrowserWindow: { getAllWindows: vi.fn(() => []) },
  dialog: {}
}))
vi.mock('electron-updater', () => ({ autoUpdater: { on: vi.fn() } }))
vi.mock('../worktree/manager', () => ({
  createWorktree: vi.fn(async () => ({
    session: { id: 'ws', portAssignments: {} },
    path: '/tmp/wt',
    branch: 'b',
    cleanup: async (): Promise<void> => undefined
  }))
}))
vi.mock('../providers/registry', () => ({
  providerRegistry: { get: vi.fn(() => ({ name: 'ollama', execute: mockExecute })) }
}))
vi.mock('child_process', () => ({ spawn: vi.fn(), execFile: vi.fn() }))
vi.mock('../output/branch-output', () => ({
  hasChanges: async () => true,
  saveUnfinishedWork: async () => false,
  writeBranchOutput: vi.fn(async () => ({ mode: 'local', branchName: 'b', branchUrl: null, prUrl: null }))
}))
vi.mock('../integrations/github', () => ({
  submitPullRequestReview: (...args: unknown[]) => mockSubmitReview(...args),
  GithubOutputError: class extends Error {}
}))

import { getDatabase } from '../db/database'
import { registerHandlers } from '../ipc/handlers'
import { executePipeline } from '../pipeline/runner'
import { getPipelineMetrics } from '../pipeline/metrics-service'
import { recordFileTouch } from '../pipeline/run-concurrency-service'
import { getHadRework } from '../game/rework-signals'

const win = { webContents: { send: vi.fn() } } as unknown as BrowserWindow
const BRANCH = 'shopfloor/run-abc12345'
let db: Database.Database
let projectPath: string

function seedRun(id: string, status: string, branch: string | null = null): void {
  db.prepare(`INSERT INTO runs (id, task_id, status, pipeline_name, branch_name) VALUES (?, 't', ?, 'default', ?)`).run(
    id,
    status,
    branch
  )
}

beforeEach(() => {
  handlers.clear()
  mockExecute.mockReset()
  mockSubmitReview.mockReset()
  db = getDatabase(':memory:')
  registerHandlers(db)
  projectPath = mkdtempSync(join(tmpdir(), 'shopfloor-rework-'))
  db.prepare(`INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p', 'p', ?, 0, 0)`).run(projectPath)
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
     VALUES ('t', 'p', 't', '', 'pending', 0, 0)`
  ).run()
})

afterEach(() => {
  db.close()
  rmSync(projectPath, { recursive: true, force: true })
})

function invoke(channel: string, ...args: unknown[]): unknown {
  const handler = handlers.get(channel)
  if (handler == null) throw new Error(`No handler for ${channel}`)
  return handler({}, ...args)
}

function run(pipelines: ShopfloorConfig['pipelines']): Promise<void> {
  seedRun('run', 'pending')
  return executePipeline({
    db,
    globalDb: db,
    win,
    projectId: 'p',
    projectPath,
    taskId: 't',
    runId: 'run',
    pipelineName: 'default',
    isEvaluation: true, // skips the unrelated after-run work (static analysis etc.)
    config: {
      version: 1,
      project: { name: 'test', max_worktrees: 2, output: { mode: 'local' } },
      pipelines,
      gates: {},
      environment: { ports: [] },
      improvement_loop: { dimensions: [], triggers: { manual: true } }
    } as unknown as ShopfloorConfig
  })
}

const noReworkRate = (): number | null => getPipelineMetrics(db, 'p', 'default').effectiveness.noReworkRate

describe('gate decisions', () => {
  async function resolveGateOf(kind: StopGateKind, done: Promise<void>, decision: string): Promise<void> {
    await vi.waitFor(() => {
      expect(db.prepare('SELECT gate_kind FROM run_pauses').get()).toEqual({ gate_kind: kind })
    })
    expect(invoke(IPC_CHANNELS.RUN_RESOLVE_GATE, { runId: 'run', stepName: 'step', decision })).toBe(true)
    await done
  }
  const storedDecision = (): unknown => db.prepare('SELECT decision FROM run_pauses').get()
  const humanGate = { default: { steps: [{ type: 'human-gate' as const, name: 'step', prompt: 'ok?' }] } }

  it('stores a rejection, which counts as rework', async () => {
    await resolveGateOf('human-gate', run(humanGate), 'reject')
    expect(storedDecision()).toEqual({ decision: 'reject' })
    expect(getHadRework(db, 'run')).toBe(true)
    expect(noReworkRate()).toBe(0)
  })

  it('stores an approval, which does not', async () => {
    await resolveGateOf('human-gate', run(humanGate), 'approve')
    expect(storedDecision()).toEqual({ decision: 'approve' })
    expect(getHadRework(db, 'run')).toBe(false)
    expect(noReworkRate()).toBe(1)
  })

  it('leaves a rejected file-overlap gate without a decision, so it is not rework', async () => {
    seedRun('other', 'running')
    recordFileTouch(db, 'other', 'shared.txt')
    const done = run({
      default: { steps: [{ type: 'custom', name: 'step', exec: 'true', touches_files: ['shared.txt'] }] }
    })
    await resolveGateOf('file-overlap', done, 'reject')
    expect(storedDecision()).toEqual({ decision: null })
    expect(getHadRework(db, 'run')).toBe(false)
  })
})

describe('if-grade-below routes', () => {
  async function runWithGrade(grade: string, elsePipeline?: string): Promise<unknown[]> {
    mockExecute.mockImplementation(async function* (step: { name: string }) {
      yield {
        type: 'token',
        content:
          step.name === 'grading' ? JSON.stringify([{ dimension: 'quality', grade, rationale: 'because' }]) : 'done'
      }
    })
    await run({
      default: {
        steps: [
          { type: 'invoke-model', name: 'agent', model: 'ollama/m' },
          {
            type: 'if-grade-below',
            name: 'check',
            dimension: 'quality',
            threshold: 'C',
            then_pipeline: 'fix',
            else_pipeline: elsePipeline
          }
        ]
      },
      fix: { steps: [{ type: 'invoke-model', name: 'fix', model: 'ollama/m' }] }
    })
    return db.prepare('SELECT run_id, step_name, dimension, branch FROM if_grade_branch_routes').all()
  }

  it('records one "then" row for a low grade, which counts as rework', async () => {
    expect(await runWithGrade('F')).toEqual([
      { run_id: 'run', step_name: 'check', dimension: 'quality', branch: 'then' }
    ])
    expect(getHadRework(db, 'run')).toBe(true)
    expect(noReworkRate()).toBe(0)
  })

  it('records one "else" row for a good grade, even with no else pipeline', async () => {
    expect(await runWithGrade('A')).toEqual([
      { run_id: 'run', step_name: 'check', dimension: 'quality', branch: 'else' }
    ])
    expect(getHadRework(db, 'run')).toBe(false)
  })
})

describe('github:submit-review', () => {
  const accepted = { id: 1, state: 'x', url: 'u' }

  beforeEach(() => {
    seedRun('run', 'success', BRANCH)
    mockSubmitReview.mockResolvedValue(accepted)
    writeFileSync(
      join(projectPath, 'shopfloor.yaml'),
      `version: 1\nproject:\n  name: t\nintegrations:\n  github:\n    repo: owner/repo\npipelines:\n  default:\n    steps: []\n`
    )
  })
  const review = (event: string, headRef?: string): Promise<unknown> =>
    invoke(IPC_CHANNELS.GITHUB_SUBMIT_REVIEW, { projectPath, prNumber: 7, review: { event }, headRef }) as Promise<unknown>
  const events = (): unknown[] => db.prepare('SELECT run_id, decision FROM pr_review_events').all()

  it('records requested changes, which count as rework', async () => {
    expect(await review('REQUEST_CHANGES', BRANCH)).toEqual(accepted)
    expect(events()).toEqual([{ run_id: 'run', decision: 'changes_requested' }])
    expect(getHadRework(db, 'run')).toBe(true)
    expect(noReworkRate()).toBe(0)
  })

  it('records an approval, which does not', async () => {
    await review('APPROVE', BRANCH)
    expect(events()).toEqual([{ run_id: 'run', decision: 'approved' }])
    expect(getHadRework(db, 'run')).toBe(false)
  })

  it.each([
    ['a comment', 'COMMENT', BRANCH],
    ['an unmatched branch', 'REQUEST_CHANGES', 'someone-elses-branch'],
    ['no branch', 'REQUEST_CHANGES', undefined]
  ])('records nothing for %s, and the review still succeeds', async (_name, event, headRef) => {
    expect(await review(event, headRef)).toEqual(accepted)
    expect(events()).toEqual([])
  })

  it('records nothing when GitHub refuses the review', async () => {
    mockSubmitReview.mockRejectedValue(new Error('422'))
    await expect(review('REQUEST_CHANGES', BRANCH)).rejects.toThrow('422')
    expect(events()).toEqual([])
  })

  it('still succeeds when the event cannot be stored', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined)
    db.exec('DROP TABLE pr_review_events')
    expect(await review('REQUEST_CHANGES', BRANCH)).toEqual(accepted)
  })
})

it('runs:get finds a task created in an earlier session once its project has been listed', () => {
  // No tasks:create in this session, exactly as after a restart.
  seedRun('run', 'failed')
  invoke(IPC_CHANNELS.TASKS_LIST, 'p')
  expect(invoke(IPC_CHANNELS.RUNS_GET, 't')).toMatchObject({ id: 'run', status: 'failed' })
})
