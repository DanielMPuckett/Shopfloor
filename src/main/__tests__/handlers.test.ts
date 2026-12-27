import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { EventEmitter } from 'events'
import type { IpcMainInvokeEvent } from 'electron'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'
import { saveStepOutputImages } from '../game/step-output-images'
import type { Project, Task, Run } from '@shared/ipc-types'

// QA fix round: `dev-server:start`'s handler calls the real `startDevServer`,
// which spawns a process — mocked here the same way `worktree.test.ts` and
// `milestone-4-integration.test.ts` already mock it, so this test proves the
// real IPC wiring without actually launching anything. Only `spawn` is
// replaced; `execFile` is left as the real implementation via
// `importOriginal` since nothing in this file calls it for real
// (`project-creation`'s own git/execFile usage is bypassed entirely by the
// `../projects/project-creation` module mock below).
class FakeDevServerChild extends EventEmitter {
  pid: number | undefined = 6161
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  kill = vi.fn()
}
let lastSpawnedDevServerChild: FakeDevServerChild | undefined
const mockSpawn = vi.fn(() => {
  lastSpawnedDevServerChild = new FakeDevServerChild()
  return lastSpawnedDevServerChild
})
vi.mock('child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('child_process')>()
  return { ...actual, spawn: (...args: unknown[]) => mockSpawn(...(args as [])) }
})

// ---------------------------------------------------------------------------
// Mock electron — ipcMain.handle is captured so we can invoke handlers
// directly in tests.
// ---------------------------------------------------------------------------

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

const registeredHandlers = new Map<string, Handler>()

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => '/tmp/test-shopfloor'),
    getVersion: vi.fn(() => '0.1.0')
  },
  ipcMain: {
    handle: vi.fn((channel: string, handler: Handler) => {
      registeredHandlers.set(channel, handler)
    })
  }
}))

// Mock the clone/new project-creation service so these handler tests only
// verify wiring (DB row inserted on success, nothing inserted on failure) —
// the service's own git/fs behavior is covered by project-creation.test.ts.
const mockCloneProject = vi.fn()
const mockScaffoldNewProject = vi.fn()

vi.mock('../projects/project-creation', () => ({
  cloneProject: (...args: unknown[]) => mockCloneProject(...args),
  scaffoldNewProject: (...args: unknown[]) => mockScaffoldNewProject(...args)
}))

// M5-02: github:merge-pull-request's handler wiring is what's under test
// (run attribution via `getRunIdForBranch`/`recordRunMerge`) — the actual
// GitHub network call is mocked out, same reasoning as
// `../projects/project-creation` above.
const mockMergePullRequest = vi.fn()
vi.mock('../integrations/github', () => ({
  mergePullRequest: (...args: unknown[]) => mockMergePullRequest(...args)
}))

// M5-08: `providers:list-evaluation-models`'s handler reads
// `providerRegistry.getStatuses()`/`.get()` directly — mocked the same way
// `pipeline.test.ts` already mocks this module, so the test below controls
// exactly which providers are "online" instead of depending on the real
// registry's live polling state. No other test in this file touches
// provider channels, so this mock doesn't affect them.
const mockGetStatuses = vi.fn()
const mockGetProvider = vi.fn()
vi.mock('../providers/registry', () => ({
  providerRegistry: {
    getStatuses: (...args: unknown[]) => mockGetStatuses(...args),
    get: (...args: unknown[]) => mockGetProvider(...args)
  }
}))

// electron-updater pulls in real Electron internals at import time (platform
// updater selection, etc.) which crashes the Vitest worker process when only
// a partial 'electron' mock is present — mock it out entirely here since
// these tests never exercise update:* behavior directly (see updater.test.ts).
vi.mock('electron-updater', () => ({
  autoUpdater: {
    autoDownload: true,
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
    on: vi.fn()
  }
}))

// A minimal fake IpcMainInvokeEvent
const fakeEvent = {} as IpcMainInvokeEvent

function invoke(channel: string, ...args: unknown[]): unknown {
  const handler = registeredHandlers.get(channel)
  if (!handler) throw new Error(`No handler registered for channel: ${channel}`)
  return handler(fakeEvent, ...args)
}

// ---------------------------------------------------------------------------
// Setup — fresh in-memory db + register handlers before each test
// ---------------------------------------------------------------------------

let currentDb: Database.Database | null = null

beforeEach(async () => {
  registeredHandlers.clear()
  currentDb = getDatabase(':memory:')

  // Import registerHandlers after clearing the map so handlers re-register
  const { registerHandlers } = await import('../ipc/handlers')
  registerHandlers(currentDb)
})

afterEach(() => {
  currentDb?.close()
  currentDb = null
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('projects:register', () => {
  it('registers a new project and returns a Project object', () => {
    // Use a path that exists (temp dir) so mkdirSync does not fail
    const projectPath = 'C:\\Users\\danie\\AppData\\Local\\Temp\\test-shopfloor-project'
    const project = invoke('projects:register', projectPath) as Project

    expect(project.id).toBeDefined()
    expect(project.name).toBe('test-shopfloor-project')
    expect(project.path).toBe(projectPath)
    expect(typeof project.createdAt).toBe('number')
  })

  it('is idempotent — re-registering the same path returns the original record', () => {
    const projectPath = 'C:\\Users\\danie\\AppData\\Local\\Temp\\test-shopfloor-idempotent'
    const first = invoke('projects:register', projectPath) as Project
    const second = invoke('projects:register', projectPath) as Project

    expect(second.id).toBe(first.id)
  })
})

describe('projects:clone', () => {
  beforeEach(() => {
    mockCloneProject.mockReset()
  })

  it('registers a project row when the clone succeeds', async () => {
    mockCloneProject.mockResolvedValue({
      path: 'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-clone-ok',
      name: 'sf-clone-ok'
    })

    const project = (await invoke('projects:clone', 'https://github.com/owner/repo.git')) as Project

    expect(mockCloneProject).toHaveBeenCalledWith('https://github.com/owner/repo.git')
    expect(project.name).toBe('sf-clone-ok')
    expect(project.path).toBe('C:\\Users\\danie\\AppData\\Local\\Temp\\sf-clone-ok')

    const projects = invoke('projects:list') as Project[]
    expect(projects.some((p) => p.id === project.id)).toBe(true)
  })

  it('inserts no DB row when the clone fails', async () => {
    mockCloneProject.mockRejectedValue(new Error('Failed to clone repository: bad url'))

    await expect(invoke('projects:clone', 'not-a-real-url')).rejects.toThrow(
      'Failed to clone repository'
    )

    const projects = invoke('projects:list') as Project[]
    expect(projects.length).toBe(0)
  })
})

describe('projects:create-new', () => {
  beforeEach(() => {
    mockScaffoldNewProject.mockReset()
  })

  it('registers a project row when scaffolding succeeds', () => {
    mockScaffoldNewProject.mockReturnValue({
      path: 'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-new-ok',
      name: 'sf-new-ok'
    })

    const project = invoke('projects:create-new', 'sf-new-ok') as Project

    expect(mockScaffoldNewProject).toHaveBeenCalledWith('sf-new-ok')
    expect(project.name).toBe('sf-new-ok')

    const projects = invoke('projects:list') as Project[]
    expect(projects.some((p) => p.id === project.id)).toBe(true)
  })

  it('inserts no DB row when scaffolding fails (e.g. name collision)', () => {
    mockScaffoldNewProject.mockImplementation(() => {
      throw new Error('A project directory named "dup" already exists.')
    })

    expect(() => invoke('projects:create-new', 'dup')).toThrow('already exists')

    const projects = invoke('projects:list') as Project[]
    expect(projects.length).toBe(0)
  })
})

describe('projects:list', () => {
  it('lists all registered projects', () => {
    invoke('projects:register', 'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-list-a')
    invoke('projects:register', 'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-list-b')

    const projects = invoke('projects:list') as Project[]
    expect(projects.length).toBe(2)
  })
})

describe('tasks:create and tasks:list', () => {
  it('creates a task and reads it back via list', () => {
    const project = invoke(
      'projects:register',
      'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-tasks-proj'
    ) as Project

    const task = invoke('tasks:create', project.id, {
      title: 'Implement feature X',
      description: 'All the details'
    }) as Task

    expect(task.id).toBeDefined()
    expect(task.projectId).toBe(project.id)
    expect(task.title).toBe('Implement feature X')
    expect(task.status).toBe('pending')

    const tasks = invoke('tasks:list', project.id) as Task[]
    expect(tasks.length).toBe(1)
    expect(tasks[0].id).toBe(task.id)
  })

  it('persists sourceIssueNumber/sourceIssueUrl when the task is created from a GitHub issue', () => {
    const project = invoke(
      'projects:register',
      'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-tasks-issue-proj'
    ) as Project

    const task = invoke('tasks:create', project.id, {
      title: 'Fix the bug from #42',
      description: 'Imported from GitHub',
      sourceIssueNumber: 42,
      sourceIssueUrl: 'https://github.com/owner/repo/issues/42'
    }) as Task

    expect(task.sourceIssueNumber).toBe(42)
    expect(task.sourceIssueUrl).toBe('https://github.com/owner/repo/issues/42')

    const tasks = invoke('tasks:list', project.id) as Task[]
    expect(tasks[0].sourceIssueNumber).toBe(42)
    expect(tasks[0].sourceIssueUrl).toBe('https://github.com/owner/repo/issues/42')
  })

  it('defaults sourceIssueNumber/sourceIssueUrl to null for free-form tasks', () => {
    const project = invoke(
      'projects:register',
      'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-tasks-nosource-proj'
    ) as Project

    const task = invoke('tasks:create', project.id, {
      title: 'A free-form task',
      description: 'No issue behind this one'
    }) as Task

    expect(task.sourceIssueNumber).toBeNull()
    expect(task.sourceIssueUrl).toBeNull()
  })

  // M5-09: evaluation runs' synthetic tasks must never appear on the
  // Hub/Board — this is the one query every Hub/Board screen goes through
  // to list a project's tasks, so this is the real entry point to prove the
  // exclusion against, not `evaluation-service.ts`'s internals directly.
  it('excludes is_evaluation tasks from tasks:list, while keeping real tasks', () => {
    const project = invoke(
      'projects:register',
      'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-tasks-eval-proj'
    ) as Project

    const realTask = invoke('tasks:create', project.id, {
      title: 'A real production order',
      description: ''
    }) as Task

    // Evaluation tasks are never created through tasks:create (that's a
    // real-task-only IPC channel) — evaluation-service.ts inserts them
    // directly with is_evaluation = 1, so the test does the same here.
    const db = currentDb!
    const now = Date.now()
    db.prepare(
      `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at, is_evaluation)
       VALUES (?, ?, ?, '', 'pending', ?, ?, 1)`
    ).run(crypto.randomUUID(), project.id, 'default — ollama/model-a', now, now)

    const tasks = invoke('tasks:list', project.id) as Task[]
    expect(tasks).toHaveLength(1)
    expect(tasks[0].id).toBe(realTask.id)
  })
})

describe('tasks:create with images / tasks:get-images', () => {
  it('persists attached images to disk and returns their metadata', () => {
    const projectPath = 'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-tasks-images'
    const project = invoke('projects:register', projectPath) as Project

    // 1x1 transparent PNG, base64-encoded
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

    const task = invoke('tasks:create', project.id, {
      title: 'Task with a screenshot',
      description: 'See attached',
      images: [{ name: 'shot.png', dataUrl: `data:image/png;base64,${pngBase64}` }]
    }) as Task

    const images = invoke('tasks:get-images', task.id) as Array<{
      filename: string
      filePath: string
    }>

    expect(images.length).toBe(1)
    expect(images[0].filename).toBe('shot.png')

    const written = readFileSync(images[0].filePath)
    expect(written.toString('base64')).toBe(pngBase64)
  })

  it('returns an empty array for a task with no images', () => {
    const projectPath = 'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-tasks-no-images'
    const project = invoke('projects:register', projectPath) as Project
    const task = invoke('tasks:create', project.id, {
      title: 'Plain task',
      description: 'No attachments'
    }) as Task

    expect(invoke('tasks:get-images', task.id)).toEqual([])
  })
})

describe('run:get-message-image', () => {
  it('reads a persisted step-output image back as a data URL', () => {
    const projectPath = 'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-step-output-image-test'
    const [persisted] = saveStepOutputImages(projectPath, 'run-1', 'msg-1', [
      { name: 'shot.png', dataUrl: 'data:image/png;base64,AAAA' }
    ])

    const result = invoke('run:get-message-image', { filePath: persisted.filePath }) as string
    expect(result).toBe('data:image/png;base64,AAAA')
  })
})

describe('runs:get', () => {
  it('returns null when no run exists for a task', () => {
    const result = invoke('runs:get', crypto.randomUUID()) as Run | null
    expect(result).toBeNull()
  })
})

describe('rules:override', () => {
  it('refuses a bypass when no rule-override gate is pending for that run/step (e.g. a locked rule, which never pauses)', () => {
    // A locked rule's failure never registers a pending gate (see
    // runner.ts's fallback-tier handling), so attempting a bypass directly
    // via this IPC handler — not just a UI affordance — is refused the same
    // way as a genuine 'locked' tier would be: there is nothing to resolve.
    const result = invoke('rules:override', {
      runId: crypto.randomUUID(),
      stepName: 'some-step',
      reason: 'I want to bypass this'
    })
    expect(result).toBe(false)
  })

  it('refuses a bypass with an empty reason', () => {
    const result = invoke('rules:override', { runId: crypto.randomUUID(), stepName: 'some-step', reason: '' })
    expect(result).toBe(false)
  })
})

describe('runs:get-limit / runs:set-limit', () => {
  // M3 Phase G: these handlers are pure wiring over run-concurrency-service's
  // getRunLimit/setRunLimit (already tested in run-concurrency-service.test.ts)
  // — this just confirms the IPC layer actually calls through to them with the
  // db for the given projectPath, not that the storage logic itself is correct.
  it('runs:get-limit calls through to getRunLimit and returns its result', async () => {
    const service = await import('../pipeline/run-concurrency-service')
    const spy = vi.spyOn(service, 'getRunLimit').mockReturnValue(3)

    const result = invoke('runs:get-limit', { projectPath: '/mock/project' })

    expect(spy).toHaveBeenCalledWith(currentDb)
    expect(result).toBe(3)

    spy.mockRestore()
  })

  it('runs:set-limit calls through to setRunLimit with the given projectPath db and limit', async () => {
    const service = await import('../pipeline/run-concurrency-service')
    const spy = vi.spyOn(service, 'setRunLimit').mockImplementation(() => {})

    invoke('runs:set-limit', { projectPath: '/mock/project', limit: 4 })

    expect(spy).toHaveBeenCalledWith(currentDb, 4)

    spy.mockRestore()
  })
})

describe('run:manual-takeover', () => {
  it('accepts a takeover request without throwing', () => {
    expect(() => invoke('run:manual-takeover', { runId: crypto.randomUUID(), nodeId: 'some-node' })).not.toThrow()
  })
})

describe('settings:set-theme / settings:get-theme', () => {
  it('stores and retrieves the theme', () => {
    invoke('settings:set-theme', 'dark')
    const theme = invoke('settings:get-theme') as string
    expect(theme).toBe('dark')
  })

  it('defaults to system when no theme has been set', () => {
    const theme = invoke('settings:get-theme') as string
    expect(theme).toBe('system')
  })

  it('updates the theme when set a second time', () => {
    invoke('settings:set-theme', 'light')
    invoke('settings:set-theme', 'dark')
    const theme = invoke('settings:get-theme') as string
    expect(theme).toBe('dark')
  })
})

describe('settings:set-experience-level / settings:get-experience-level', () => {
  it('returns null when the developer has never answered (so the wizard knows to ask)', () => {
    const level = invoke('settings:get-experience-level') as string | null
    expect(level).toBeNull()
  })

  it('stored once, does not revert to unanswered on later reads (no re-prompt)', () => {
    invoke('settings:set-experience-level', 'regular')

    // Simulate re-reading on a later add-project flow — same process, same
    // global DB — any number of times.
    expect(invoke('settings:get-experience-level')).toBe('regular')
    expect(invoke('settings:get-experience-level')).toBe('regular')
  })

  it('skipping records the documented default ("familiar"), not null or another tier', () => {
    // The wizard calls set-experience-level with the skip default itself
    // (ProjectSetupWizard.EXPERIENCE_SKIP_DEFAULT) rather than leaving the
    // answer blank — this just verifies storage round-trips that value like
    // any other answer.
    invoke('settings:set-experience-level', 'familiar')
    expect(invoke('settings:get-experience-level')).toBe('familiar')
  })

  it('a later answer overwrites an earlier one', () => {
    invoke('settings:set-experience-level', 'new')
    invoke('settings:set-experience-level', 'regular')
    expect(invoke('settings:get-experience-level')).toBe('regular')
  })
})

// ---------------------------------------------------------------------------
// dev-server:start / dev-server:stop / dev-server:has-start-script
// (QA fix round) — the gap QA found: `startDevServer`/`stopDevServer` were
// unit-tested directly (dev-server.test.ts) but never reachable through the
// IPC surface the real app actually uses. These tests go through `invoke()`
// the same way every other handler test in this file does, so a regression
// that only breaks the wiring (not `startDevServer` itself) would be caught
// here, not just in dev-server.test.ts.
// ---------------------------------------------------------------------------

describe('dev-server:start / dev-server:stop / dev-server:has-start-script', () => {
  let projectPath: string
  let worktreeSessionId: string

  // Writes shopfloor.yaml only — kept separate from `seedWorktreeSession`'s
  // one-time DB row inserts so a single test can flip `environment.start`
  // on/off for the same `projectPath` without re-inserting a `projects` row
  // for a path that already has one (`projects.path` is UNIQUE).
  function writeShopfloorYaml(withStartScript: boolean): void {
    const baseYaml = `version: 1
project:
  name: Test Project
  max_worktrees: 2
  output:
    mode: local
pipelines:
  default:
    steps: []
`
    const yaml = withStartScript
      ? `${baseYaml}environment:
  start:
    unix: "fake-dev-server"
    windows: "fake-dev-server"
`
      : baseYaml

    writeFileSync(join(projectPath, 'shopfloor.yaml'), yaml, 'utf8')
  }

  function seedWorktreeSession(withStartScript: boolean): void {
    const db = currentDb!
    const now = Date.now()
    const projectId = crypto.randomUUID()
    const taskId = crypto.randomUUID()
    const runId = crypto.randomUUID()
    worktreeSessionId = crypto.randomUUID()

    db.prepare(
      'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(projectId, 'dev-server-test-project', projectPath, now, now)
    db.prepare(
      `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
       VALUES (?, ?, 'task', '', 'pending', ?, ?)`
    ).run(taskId, projectId, now, now)
    db.prepare(`INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'pending')`).run(runId, taskId)
    db.prepare(
      `INSERT INTO worktree_sessions (id, run_id, project_id, path, branch, port_assignments, status, started_at)
       VALUES (?, ?, ?, ?, 'shopfloor/run-test', ?, 'active', ?)`
    ).run(worktreeSessionId, runId, projectId, projectPath, JSON.stringify({ web: 4100 }), now)

    writeShopfloorYaml(withStartScript)
  }

  beforeEach(() => {
    projectPath = mkdtempSync(join(tmpdir(), 'shopfloor-devserver-handlers-'))
    mockSpawn.mockClear()
    lastSpawnedDevServerChild = undefined
  })

  afterEach(() => {
    rmSync(projectPath, { recursive: true, force: true })
  })

  it('has-start-script reports true when environment.start is configured, false otherwise', () => {
    seedWorktreeSession(true)
    expect(invoke('dev-server:has-start-script', { projectPath })).toBe(true)

    writeShopfloorYaml(false)
    expect(invoke('dev-server:has-start-script', { projectPath })).toBe(false)
  })

  it('start spawns the real process through the IPC handler and get-status reports it running', () => {
    seedWorktreeSession(true)

    const result = invoke('dev-server:start', { projectPath, worktreeSessionId }) as {
      started: boolean
      port: number | null
    }
    expect(result.started).toBe(true)
    expect(typeof result.port).toBe('number')
    expect(mockSpawn).toHaveBeenCalledWith(
      'fake-dev-server',
      [],
      expect.objectContaining({ cwd: projectPath })
    )

    const status = invoke('dev-server:get-status', { projectPath, worktreeSessionId }) as {
      running: boolean
      port: number
    } | null
    expect(status).not.toBeNull()
    expect(status!.running).toBe(true)
    expect(status!.port).toBe(result.port)
  })

  it('start is a no-op (started: false) when no environment.start is configured', () => {
    seedWorktreeSession(false)

    const result = invoke('dev-server:start', { projectPath, worktreeSessionId }) as {
      started: boolean
      port: number | null
    }
    expect(result.started).toBe(false)
    expect(result.port).toBeNull()
    expect(mockSpawn).not.toHaveBeenCalled()
  })

  it('stop kills the live process through the IPC handler and get-status reflects it', () => {
    seedWorktreeSession(true)
    invoke('dev-server:start', { projectPath, worktreeSessionId })
    expect(lastSpawnedDevServerChild).toBeDefined()

    invoke('dev-server:stop', { projectPath, worktreeSessionId })

    expect(lastSpawnedDevServerChild!.kill).toHaveBeenCalledTimes(1)
    const status = invoke('dev-server:get-status', { projectPath, worktreeSessionId }) as {
      running: boolean
    } | null
    expect(status).not.toBeNull()
    expect(status!.running).toBe(false)
  })

  it('start throws for an unknown worktree session rather than silently no-opping', () => {
    seedWorktreeSession(true)
    expect(() => invoke('dev-server:start', { projectPath, worktreeSessionId: crypto.randomUUID() })).toThrow(
      /No worktree session/
    )
  })
})

// ---------------------------------------------------------------------------
// M5-02: merge-commit attribution + "held after merge" status — exercised
// through the real IPC handlers (not the underlying held-after-merge.ts
// functions directly), per the backend-engineer convention of proving the
// human-reachable entry point actually works.
// ---------------------------------------------------------------------------
describe('github:merge-pull-request (run attribution) + held-after-merge handlers', () => {
  let projectPath: string
  let taskId: string
  let runId: string

  beforeEach(() => {
    mockMergePullRequest.mockReset()
    projectPath = mkdtempSync(join(tmpdir(), 'shopfloor-merge-handlers-'))
    writeFileSync(
      join(projectPath, 'shopfloor.yaml'),
      `version: 1\nproject:\n  name: Test Project\n  max_worktrees: 2\n  output:\n    mode: local\nintegrations:\n  github:\n    repo: owner/repo\npipelines:\n  default:\n    steps: []\n`,
      'utf8'
    )

    const db = currentDb!
    const now = Date.now()
    const projectId = crypto.randomUUID()
    taskId = crypto.randomUUID()
    runId = crypto.randomUUID()
    db.prepare(
      'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(projectId, 'merge-test-project', projectPath, now, now)
    db.prepare(
      `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
       VALUES (?, ?, 'task', '', 'pending', ?, ?)`
    ).run(taskId, projectId, now, now)
    db.prepare(`INSERT INTO runs (id, task_id, status, branch_name) VALUES (?, ?, 'success', ?)`).run(
      runId,
      taskId,
      'shopfloor/run-abc12345'
    )
  })

  afterEach(() => {
    rmSync(projectPath, { recursive: true, force: true })
  })

  it('merging with a matching headRef persists the merge SHA against the run and returns its runId', async () => {
    mockMergePullRequest.mockResolvedValue({ merged: true, sha: 'deadbeef', message: 'ok' })

    const result = (await invoke('github:merge-pull-request', {
      projectPath,
      prNumber: 7,
      headRef: 'shopfloor/run-abc12345'
    })) as { merged: boolean; sha: string; runId: string | null }

    expect(result.runId).toBe(runId)

    const merged = invoke('runs:list-merged', { projectPath }) as Array<{ runId: string; mergeCommitSha: string }>
    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({ runId, mergeCommitSha: 'deadbeef' })
  })

  it('merging with no matching headRef still succeeds but attributes to no run', async () => {
    mockMergePullRequest.mockResolvedValue({ merged: true, sha: 'deadbeef', message: 'ok' })

    const result = (await invoke('github:merge-pull-request', {
      projectPath,
      prNumber: 7,
      headRef: 'some-unrelated-branch'
    })) as { runId: string | null }

    expect(result.runId).toBeNull()
    expect(invoke('runs:list-merged', { projectPath })).toEqual([])
  })

  it('the manual flag takes effect immediately', async () => {
    mockMergePullRequest.mockResolvedValue({ merged: true, sha: 'sha-1', message: 'ok' })
    await invoke('github:merge-pull-request', { projectPath, prNumber: 7, headRef: 'shopfloor/run-abc12345' })

    invoke('runs:flag-held-after-merge', { projectPath, runId, rationale: 'reverted in #9' })

    const merged = invoke('runs:list-merged', { projectPath }) as Array<{
      flags: Array<{ source: string; status: string; rationale: string | null }>
    }>
    expect(merged[0].flags).toEqual([
      expect.objectContaining({ source: 'manual', status: 'active', rationale: 'reverted in #9' })
    ])
  })

  it('a rejected suggested attribution is excluded from held-after-merge:list-pending and never counted', async () => {
    mockMergePullRequest.mockResolvedValue({ merged: true, sha: 'sha-1', message: 'ok' })
    await invoke('github:merge-pull-request', { projectPath, prNumber: 7, headRef: 'shopfloor/run-abc12345' })

    // Simulate the automatic path having already created a pending
    // suggestion (the git-blame job itself is exercised in
    // held-after-merge.test.ts) by inserting directly — this test is about
    // the confirm/reject IPC handlers, not re-deriving the blame.
    const db = currentDb!
    const flagId = crypto.randomUUID()
    db.prepare(
      `INSERT INTO held_after_merge_flags (id, run_id, source, status, rationale, created_at)
       VALUES (?, ?, 'suggested', 'pending', 'blamed', ?)`
    ).run(flagId, runId, Date.now())

    expect(invoke('held-after-merge:list-pending', { projectPath })).toHaveLength(1)

    invoke('held-after-merge:reject', { projectPath, id: flagId })

    expect(invoke('held-after-merge:list-pending', { projectPath })).toEqual([])
    const merged = invoke('runs:list-merged', { projectPath }) as Array<{
      flags: Array<{ source: string; status: string }>
    }>
    expect(merged[0].flags.find((f) => f.source === 'suggested')?.status).toBe('rejected')
  })

  it('confirming a suggested attribution moves it out of the pending list', async () => {
    mockMergePullRequest.mockResolvedValue({ merged: true, sha: 'sha-1', message: 'ok' })
    await invoke('github:merge-pull-request', { projectPath, prNumber: 7, headRef: 'shopfloor/run-abc12345' })

    const db = currentDb!
    const flagId = crypto.randomUUID()
    db.prepare(
      `INSERT INTO held_after_merge_flags (id, run_id, source, status, rationale, created_at)
       VALUES (?, ?, 'suggested', 'pending', 'blamed', ?)`
    ).run(flagId, runId, Date.now())

    invoke('held-after-merge:confirm', { projectPath, id: flagId })

    expect(invoke('held-after-merge:list-pending', { projectPath })).toEqual([])
    const merged = invoke('runs:list-merged', { projectPath }) as Array<{
      flags: Array<{ source: string; status: string }>
    }>
    expect(merged[0].flags.find((f) => f.source === 'suggested')?.status).toBe('confirmed')
  })
})

// ---------------------------------------------------------------------------
// M5-10: the `rewrite_skill` approval-gate queue — exercised through the
// real IPC handlers (list/approve/reject), per the same "prove the real
// entry point works" convention as the held-after-merge block above.
// ---------------------------------------------------------------------------
describe('rewrite-skill-proposals handlers', () => {
  let projectDir: string
  const projectId = 'proj-rewrite-1'

  beforeEach(() => {
    projectDir = mkdtempSync(join(tmpdir(), 'shopfloor-rewrite-handlers-'))
    currentDb!
      .prepare('INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(projectId, 'rewrite-test-project', projectDir, Date.now(), Date.now())
  })

  afterEach(() => {
    rmSync(projectDir, { recursive: true, force: true })
  })

  function targetPath(): string {
    return join(projectDir, '.claude', 'skills', 'spec-adherence', 'SKILL.md')
  }

  function insertProposal(status: 'pending' | 'approved' | 'rejected' = 'pending'): string {
    const id = crypto.randomUUID()
    currentDb!
      .prepare(
        `INSERT INTO rewrite_skill_proposals
           (id, project_id, dimension, target_path, old_content, new_content, rationale, status, created_at)
         VALUES (?, ?, 'spec_adherence', ?, NULL, 'new content', 'missed AC', ?, ?)`
      )
      .run(id, projectId, targetPath(), status, Date.now())
    return id
  }

  it('lists proposals for the project', () => {
    insertProposal()
    const result = invoke('rewrite-skill-proposals:list', { projectPath: projectDir, projectId }) as Array<{
      dimension: string
      status: string
    }>
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({ dimension: 'spec_adherence', status: 'pending' })
  })

  it('approving a proposal writes new_content to target_path and marks it approved', () => {
    const id = insertProposal()
    const approved = invoke('rewrite-skill-proposals:approve', { projectPath: projectDir, id }) as {
      status: string
    }
    expect(approved.status).toBe('approved')
    expect(readFileSync(targetPath(), 'utf8')).toBe('new content')
  })

  it('rejecting a proposal marks it rejected and never writes to disk', () => {
    const id = insertProposal()
    const rejected = invoke('rewrite-skill-proposals:reject', { projectPath: projectDir, id }) as {
      status: string
    }
    expect(rejected.status).toBe('rejected')
    expect(() => readFileSync(targetPath(), 'utf8')).toThrow()
  })
})

describe('metrics:get-pipeline', () => {
  const projectId = 'proj-metrics-1'
  const projectPath = '/tmp/metrics-project'

  beforeEach(() => {
    currentDb!
      .prepare('INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(projectId, 'metrics-test-project', projectPath, Date.now(), Date.now())
    currentDb!
      .prepare(
        `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
         VALUES ('task-1', ?, 't', '', 'pending', ?, ?)`
      )
      .run(projectId, Date.now(), Date.now())
  })

  it('exercises the real IPC entry point end-to-end against a mixed rework/held fixture', () => {
    // run-A: no rework. run-B: HAS rework (retry_task).
    currentDb!
      .prepare(
        `INSERT INTO runs (id, task_id, status, started_at, completed_at, pipeline_name) VALUES ('run-A', 'task-1', 'success', 1000, 2000, 'default')`
      )
      .run()
    currentDb!
      .prepare(
        `INSERT INTO runs (id, task_id, status, started_at, completed_at, pipeline_name) VALUES ('run-B', 'task-1', 'success', 1000, 3000, 'default')`
      )
      .run()
    currentDb!
      .prepare(
        `INSERT INTO grade_results (id, run_id, dimension, grade, rationale, trigger_action, created_at)
         VALUES ('gr-1', 'run-B', 'spec_adherence', 'D', 'needs rework', 'retry_task', ?)`
      )
      .run(Date.now())
    currentDb!
      .prepare(
        `INSERT INTO wave_steps (id, run_id, step_name, step_type, status, input_tokens, output_tokens, duration_ms)
         VALUES ('ws-a', 'run-A', 'build', 'invoke-model', 'complete', 100, 50, 500)`
      )
      .run()
    currentDb!
      .prepare(
        `INSERT INTO wave_steps (id, run_id, step_name, step_type, status, input_tokens, output_tokens, duration_ms)
         VALUES ('ws-b', 'run-B', 'build', 'invoke-model', 'complete', 150, 60, 700)`
      )
      .run()

    const result = invoke('metrics:get-pipeline', {
      projectPath,
      projectId,
      pipelineName: 'default'
    }) as {
      pipelineName: string
      runCount: number
      effectiveness: { noReworkRate: number | null }
      nodes: Array<{ stepName: string }>
    }

    expect(result.pipelineName).toBe('default')
    expect(result.runCount).toBe(2)
    expect(result.effectiveness.noReworkRate).toBeCloseTo(0.5)
    expect(result.nodes).toHaveLength(1)
    expect(result.nodes[0]?.stepName).toBe('build')
  })

  it('a project with no runs yet returns zeroed metrics rather than erroring', () => {
    const result = invoke('metrics:get-pipeline', {
      projectPath,
      projectId,
      pipelineName: 'default'
    }) as { runCount: number }
    expect(result.runCount).toBe(0)
  })
})

describe('providers:list-evaluation-models', () => {
  beforeEach(() => {
    mockGetStatuses.mockReset()
    mockGetProvider.mockReset()
  })

  it('excludes an offline provider entirely (QA note: toggle offline, confirm it disappears)', async () => {
    mockGetStatuses.mockReturnValue([
      { name: 'anthropic', online: true, checkedAt: Date.now() },
      { name: 'ollama', online: false, checkedAt: Date.now() }
    ])
    mockGetProvider.mockImplementation((name: string) => {
      if (name === 'anthropic') {
        return { name: 'anthropic', listModels: () => ['anthropic/claude-sonnet-5-5'] }
      }
      // Still registered (so a naive "unknown provider" check wouldn't
      // catch this), but offline — the handler must never call its
      // listModels() at all.
      return { name: 'ollama', listModels: vi.fn(() => { throw new Error('should not be called') }) }
    })

    const result = (await invoke('providers:list-evaluation-models')) as Array<{ id: string }>

    expect(result).toHaveLength(1)
    expect(result[0]?.id).toBe('anthropic')
  })

  it('returns no groups when no provider is online', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: false, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue({ name: 'anthropic', listModels: () => ['anthropic/claude-sonnet-5-5'] })

    const result = await invoke('providers:list-evaluation-models')

    expect(result).toEqual([])
  })

  it('awaits an async listModels() (Ollama) and shapes its raw names into {provider}/{model} ids', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'ollama', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue({
      name: 'ollama',
      listModels: () => Promise.resolve(['llama3.2', 'codellama'])
    })

    const result = (await invoke('providers:list-evaluation-models')) as Array<{
      id: string
      label: string
      singleModel: boolean
      models: Array<{ id: string; label: string }>
    }>

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      id: 'ollama',
      label: 'Ollama',
      singleModel: false,
      models: [
        { id: 'ollama/llama3.2', label: 'llama3.2' },
        { id: 'ollama/codellama', label: 'codellama' }
      ]
    })
  })

  it('renders a single-model provider (Codex/Cursor) as singleModel: true with one row', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'codex', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue({ name: 'codex', listModels: () => ['codex'] })

    const result = (await invoke('providers:list-evaluation-models')) as Array<{
      singleModel: boolean
      models: Array<{ id: string; label: string }>
    }>

    expect(result[0]).toMatchObject({ singleModel: true, models: [{ id: 'codex', label: 'Codex' }] })
  })

  it("does not let one online provider's listModels() rejection drop every other online provider", async () => {
    mockGetStatuses.mockReturnValue([
      { name: 'ollama', online: true, checkedAt: Date.now() },
      { name: 'anthropic', online: true, checkedAt: Date.now() }
    ])
    mockGetProvider.mockImplementation((name: string) => {
      if (name === 'ollama') {
        return { name: 'ollama', listModels: () => Promise.reject(new Error('fetch failed')) }
      }
      return { name: 'anthropic', listModels: () => ['anthropic/claude-sonnet-5-5'] }
    })

    const result = (await invoke('providers:list-evaluation-models')) as Array<{ id: string }>

    expect(result.map((g) => g.id)).toEqual(['anthropic'])
  })
})

// ---------------------------------------------------------------------------
// Post-milestone-5 rule-override display ticket — AC #1: a run with at
// least one recorded override shows it in the app after the run completes,
// confirmed by querying the DB directly for a seeded override and reading
// it back through the new IPC channel (not the in-session path).
// ---------------------------------------------------------------------------

describe('rule-overrides:list-for-run', () => {
  it('returns a seeded override for the run, read back through the IPC channel', () => {
    const project = invoke(
      'projects:register',
      'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-rule-overrides-proj'
    ) as Project

    const task = invoke('tasks:create', project.id, {
      title: 'Task with an override',
      description: ''
    }) as Task

    const runId = crypto.randomUUID()
    currentDb!.prepare("INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'success')").run(runId, task.id)

    const overrideId = crypto.randomUUID()
    currentDb!
      .prepare(
        `INSERT INTO rule_overrides (id, run_id, node_id, rule_id, overridden_by, reason, created_at)
         VALUES (?, ?, 'node-1', 'rule-no-console-log', 'human', 'Needed for debugging this release', ?)`
      )
      .run(overrideId, runId, Date.now())

    const result = invoke('rule-overrides:list-for-run', { projectPath: project.path, runId }) as Array<{
      id: string
      runId: string
      nodeId: string
      ruleId: string
      overriddenBy: string
      reason: string
    }>

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      id: overrideId,
      runId,
      nodeId: 'node-1',
      ruleId: 'rule-no-console-log',
      overriddenBy: 'human',
      reason: 'Needed for debugging this release'
    })
  })

  it('returns an empty array for a run with no recorded overrides', () => {
    const project = invoke(
      'projects:register',
      'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-rule-overrides-none-proj'
    ) as Project

    const task = invoke('tasks:create', project.id, {
      title: 'Task without an override',
      description: ''
    }) as Task

    const runId = crypto.randomUUID()
    currentDb!.prepare("INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'success')").run(runId, task.id)

    const result = invoke('rule-overrides:list-for-run', { projectPath: project.path, runId })

    expect(result).toEqual([])
  })
})
