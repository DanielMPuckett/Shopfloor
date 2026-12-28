import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { getDatabase } from '../db/database'
import type Database from 'better-sqlite3'

// ---------------------------------------------------------------------------
// Mock electron so the module loads without a running Electron process
// ---------------------------------------------------------------------------
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => ':memory:') },
  safeStorage: { isEncryptionAvailable: () => false }
}))

// ---------------------------------------------------------------------------
// Mock child_process.execFile
// ---------------------------------------------------------------------------
const mockExecFile = vi.fn()

vi.mock('child_process', () => ({
  execFile: (...args: unknown[]) => mockExecFile(...args)
}))

// ---------------------------------------------------------------------------
// Mock the GitHub integration's PR-creation API call
// ---------------------------------------------------------------------------
const mockCreatePullRequest = vi.fn()

vi.mock('../integrations/github', async () => {
  const actual = await vi.importActual<typeof import('../integrations/github')>('../integrations/github')
  return {
    ...actual,
    createPullRequest: (...args: unknown[]) => mockCreatePullRequest(...args)
  }
})

/**
 * Set up mockExecFile to call its callback-style last argument with the given
 * stdout value.  util.promisify wraps execFile with a callback contract.
 */
function setupExecFileMock(stdout = ''): void {
  mockExecFile.mockImplementation(
    (
      _cmd: string,
      _args: string[],
      callback: (err: null | Error, out: { stdout: string; stderr: string }) => void
    ) => {
      callback(null, { stdout, stderr: '' })
    }
  )
}

function setupExecFileMockSequence(responses: Array<{ stdout?: string; error?: Error }>): void {
  let callIndex = 0
  mockExecFile.mockImplementation(
    (_cmd: string, args: string[], ...rest: unknown[]) => {
      // Options, such as the environment of a push, may come before the callback.
      const callback = rest.at(-1) as (err: Error | null, out: { stdout: string; stderr: string }) => void
      // The worktree is on the run's branch; not part of the scripted responses.
      if (args[2] === 'rev-parse' && args[3] === 'HEAD') {
        callback(null, { stdout: 'sha\nsha\n', stderr: '' })
        return
      }
      const response = responses[callIndex] ?? { stdout: '' }
      callIndex++
      if (response.error) {
        callback(response.error, { stdout: '', stderr: '' })
      } else {
        callback(null, { stdout: response.stdout ?? '', stderr: '' })
      }
    }
  )
}

// ---------------------------------------------------------------------------
// DB helpers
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
     VALUES (?, ?, 'My Task', '', 'pending', ?, ?)`
  ).run(taskId, projectId, now, now)
}

function seedRun(db: Database.Database, runId: string, taskId: string): void {
  db.prepare("INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'pending')").run(runId, taskId)
}

// ---------------------------------------------------------------------------
// constructBranchUrl unit tests
// ---------------------------------------------------------------------------

import { constructBranchUrl } from '../output/branch-output'

describe('constructBranchUrl', () => {
  it('parses SSH GitHub remote', () => {
    const url = constructBranchUrl('git@github.com:owner/repo.git', 'shopfloor/run-abc')
    expect(url).toBe('https://github.com/owner/repo/tree/shopfloor/run-abc')
  })

  it('parses HTTPS GitHub remote', () => {
    const url = constructBranchUrl('https://github.com/owner/repo', 'feat/my-branch')
    expect(url).toBe('https://github.com/owner/repo/tree/feat/my-branch')
  })

  it('parses HTTPS GitHub remote with .git suffix', () => {
    const url = constructBranchUrl('https://github.com/owner/repo.git', 'main')
    expect(url).toBe('https://github.com/owner/repo/tree/main')
  })

  it('parses SSH GitLab remote', () => {
    const url = constructBranchUrl('git@gitlab.com:owner/repo.git', 'shopfloor/run-def')
    expect(url).toBe('https://gitlab.com/owner/repo/-/tree/shopfloor/run-def')
  })

  it('parses HTTPS GitLab remote', () => {
    const url = constructBranchUrl('https://gitlab.com/owner/repo', 'feature-x')
    expect(url).toBe('https://gitlab.com/owner/repo/-/tree/feature-x')
  })

  it('returns null for unrecognised remote format', () => {
    const url = constructBranchUrl('svn+ssh://svn.example.com/repo', 'trunk')
    expect(url).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// writeBranchOutput integration tests
// ---------------------------------------------------------------------------

import { writeBranchOutput } from '../output/branch-output'
import type { ShopfloorConfig } from '../../shared/pipeline-types'

function makeConfig(mode: 'local' | 'branch' | 'pr', repo: string | null = 'owner/repo'): ShopfloorConfig {
  return {
    version: 1,
    project: { name: 'test', max_worktrees: 2, output: { mode } },
    pipelines: { default: { steps: [] } },
    gates: {},
    environment: { ports: [] },
    improvement_loop: { dimensions: [], triggers: { manual: true } },
    integrations: { github: { repo } }
  }
}

describe('writeBranchOutput', () => {
  let db: Database.Database
  let projectId: string
  let taskId: string
  let runId: string

  beforeEach(() => {
    projectId = crypto.randomUUID()
    taskId = crypto.randomUUID()
    runId = crypto.randomUUID()
    db = getDatabase(':memory:')
    seedProject(db, projectId)
    seedTask(db, taskId, projectId)
    seedRun(db, runId, taskId)
    mockExecFile.mockReset()
    mockCreatePullRequest.mockReset()
  })

  afterEach(() => {
    db.close()
  })

  // ---- local mode ----------------------------------------------------------

  it('local mode returns null URLs and does not call git push', async () => {
    setupExecFileMock()

    const result = await writeBranchOutput({
      db,
      projectPath: '/tmp/proj',
      runId,
      worktreePath: '/tmp/wt',
      branchName: 'shopfloor/run-abc',
      config: makeConfig('local'),
      taskTitle: 'My Task'
    })

    expect(result.mode).toBe('local')
    expect(result.branchUrl).toBeNull()
    expect(result.prUrl).toBeNull()

    const pushCall = mockExecFile.mock.calls.find(
      (c: unknown[]) => Array.isArray(c[1]) && (c[1] as string[]).includes('push')
    )
    expect(pushCall).toBeUndefined()
  })

  // ---- branch mode — SSH remote --------------------------------------------

  it('branch mode calls git push and constructs correct GitHub branch URL from SSH remote', async () => {
    setupExecFileMockSequence([
      { stdout: '' }, // git add -A
      { error: Object.assign(new Error('exit code 1'), { code: 1 }) }, // git diff --staged --quiet (1 = has staged changes)
      { stdout: '' }, // git commit
      { stdout: '' }, // git push
      { stdout: 'git@github.com:owner/repo.git\n' } // git remote get-url
    ])

    const result = await writeBranchOutput({
      db,
      projectPath: '/tmp/proj',
      runId,
      worktreePath: '/tmp/wt',
      branchName: 'shopfloor/run-abc',
      config: makeConfig('branch'),
      taskTitle: 'My Task'
    })

    expect(result.mode).toBe('branch')
    expect(result.branchUrl).toBe(
      'https://github.com/owner/repo/tree/shopfloor/run-abc'
    )
    expect(result.prUrl).toBeNull()

    const pushCall = mockExecFile.mock.calls.find(
      (c: unknown[]) => Array.isArray(c[1]) && (c[1] as string[]).includes('push')
    )
    expect(pushCall).toBeDefined()

    // Verify DB was updated
    const row = db
      .prepare('SELECT branch_name, branch_url FROM runs WHERE id = ?')
      .get(runId) as { branch_name: string; branch_url: string }
    expect(row.branch_name).toBe('shopfloor/run-abc')
    expect(row.branch_url).toBe('https://github.com/owner/repo/tree/shopfloor/run-abc')
  })

  // ---- branch mode — HTTPS remote ------------------------------------------

  it('branch mode constructs correct URL from HTTPS remote', async () => {
    setupExecFileMockSequence([
      { stdout: '' }, // git add -A
      { error: Object.assign(new Error('exit code 1'), { code: 1 }) }, // git diff --staged --quiet (has changes)
      { stdout: '' }, // git commit
      { stdout: '' }, // git push
      { stdout: 'https://github.com/owner/my-repo\n' } // git remote get-url
    ])

    const result = await writeBranchOutput({
      db,
      projectPath: '/tmp/proj',
      runId,
      worktreePath: '/tmp/wt',
      branchName: 'feat/xyz',
      config: makeConfig('branch'),
      taskTitle: 'My Task'
    })

    expect(result.branchUrl).toBe('https://github.com/owner/my-repo/tree/feat/xyz')
  })

  // ---- branch mode — git push error ----------------------------------------

  it('error in git push returns null branchUrl (non-fatal)', async () => {
    setupExecFileMockSequence([
      { stdout: '' }, // git add -A
      { error: Object.assign(new Error('exit code 1'), { code: 1 }) }, // git diff --staged --quiet (has changes)
      { stdout: '' }, // git commit
      { error: new Error('push failed') } // git push fails
    ])

    const result = await writeBranchOutput({
      db,
      projectPath: '/tmp/proj',
      runId,
      worktreePath: '/tmp/wt',
      branchName: 'shopfloor/run-err',
      config: makeConfig('branch'),
      taskTitle: 'My Task'
    })

    expect(result.branchUrl).toBeNull()
    expect(result.prUrl).toBeNull()
  })

  it("falls back to git's own sign-in when the connected account may not push", async () => {
    setupExecFileMockSequence([
      { stdout: '' }, // git add -A
      { error: Object.assign(new Error('exit code 1'), { code: 1 }) }, // git diff --staged --quiet (has changes)
      { stdout: '' }, // git commit
      { error: new Error('403') }, // git push as the connected account
      { stdout: '' }, // git push
      { stdout: 'https://github.com/owner/repo.git\n' } // git remote get-url
    ])

    const result = await writeBranchOutput({
      db,
      projectPath: '/tmp/proj',
      runId,
      worktreePath: '/tmp/wt',
      branchName: 'shopfloor/run-abc',
      config: { ...makeConfig('branch'), integrations: { github: { repo: 'owner/repo' } } },
      taskTitle: 'My Task'
    })

    expect(result.branchUrl).toBe('https://github.com/owner/repo/tree/shopfloor/run-abc')
    const pushes = mockExecFile.mock.calls.filter((call) => (call[1] as string[]).includes('push'))
    expect(pushes.map((call) => call.length)).toEqual([4, 3]) // Only the first has an environment.
  })

  // ---- pr mode — calls gh pr create after pushing --------------------------

  it('pr mode creates the PR via the GitHub API after pushing', async () => {
    setupExecFileMockSequence([
      { stdout: '' }, // git add -A
      { error: Object.assign(new Error('exit code 1'), { code: 1 }) }, // git diff --staged --quiet (has changes)
      { stdout: '' }, // git commit
      { stdout: '' }, // git push
      { stdout: 'git@github.com:owner/repo.git\n' }, // git remote get-url
      { stdout: 'refs/remotes/origin/main\n' } // git symbolic-ref (default branch)
    ])
    mockCreatePullRequest.mockResolvedValue({ url: 'https://github.com/owner/repo/pull/42', number: 42 })

    const result = await writeBranchOutput({
      db,
      projectPath: '/tmp/proj',
      runId,
      worktreePath: '/tmp/wt',
      branchName: 'shopfloor/run-pr',
      config: makeConfig('pr'),
      taskTitle: 'My PR Task'
    })

    expect(result.mode).toBe('pr')
    expect(result.prUrl).toBe('https://github.com/owner/repo/pull/42')
    expect(result.branchUrl).toBe('https://github.com/owner/repo/tree/shopfloor/run-pr')

    expect(mockCreatePullRequest).toHaveBeenCalledWith({
      repo: 'owner/repo',
      title: 'My PR Task',
      body: expect.stringContaining(`Created by Shopfloor run ${runId}`),
      head: 'shopfloor/run-pr',
      base: 'main'
    })
  })

  it('PR body references the source issue with a closing keyword when the task has one', async () => {
    setupExecFileMockSequence([
      { stdout: '' },
      { error: Object.assign(new Error('exit code 1'), { code: 1 }) },
      { stdout: '' },
      { stdout: '' },
      { stdout: 'git@github.com:owner/repo.git\n' },
      { stdout: 'refs/remotes/origin/main\n' }
    ])
    mockCreatePullRequest.mockResolvedValue({ url: 'https://github.com/owner/repo/pull/7', number: 7 })

    await writeBranchOutput({
      db,
      projectPath: '/tmp/proj',
      runId,
      worktreePath: '/tmp/wt',
      branchName: 'shopfloor/run-issue',
      config: makeConfig('pr'),
      taskTitle: 'My PR Task',
      sourceIssueNumber: 123
    })

    expect(mockCreatePullRequest).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.stringContaining('Closes #123') })
    )
  })

  // ---- rule overrides in the PR body (post-milestone-5 ticket AC #2) ------

  it('PR body includes a rule-overrides section when the run has recorded overrides', async () => {
    setupExecFileMockSequence([
      { stdout: '' },
      { error: Object.assign(new Error('exit code 1'), { code: 1 }) },
      { stdout: '' },
      { stdout: '' },
      { stdout: 'git@github.com:owner/repo.git\n' },
      { stdout: 'refs/remotes/origin/main\n' }
    ])
    mockCreatePullRequest.mockResolvedValue({ url: 'https://github.com/owner/repo/pull/9', number: 9 })

    db.prepare(
      `INSERT INTO rule_overrides (id, run_id, node_id, rule_id, overridden_by, reason, created_at)
       VALUES (?, ?, 'implement', 'no-console-log', 'human', 'Needed for debugging this release', ?)`
    ).run(crypto.randomUUID(), runId, Date.now())

    await writeBranchOutput({
      db,
      projectPath: '/tmp/proj',
      runId,
      worktreePath: '/tmp/wt',
      branchName: 'shopfloor/run-overrides',
      config: makeConfig('pr'),
      taskTitle: 'A Task With An Override'
    })

    expect(mockCreatePullRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.stringContaining(
          '## Rule overrides\n- `no-console-log` at `implement` — overridden by human: Needed for debugging this release'
        )
      })
    )
  })

  it('PR body has no rule-overrides section when the run has none', async () => {
    setupExecFileMockSequence([
      { stdout: '' },
      { error: Object.assign(new Error('exit code 1'), { code: 1 }) },
      { stdout: '' },
      { stdout: '' },
      { stdout: 'git@github.com:owner/repo.git\n' },
      { stdout: 'refs/remotes/origin/main\n' }
    ])
    mockCreatePullRequest.mockResolvedValue({ url: 'https://github.com/owner/repo/pull/10', number: 10 })

    await writeBranchOutput({
      db,
      projectPath: '/tmp/proj',
      runId,
      worktreePath: '/tmp/wt',
      branchName: 'shopfloor/run-no-overrides',
      config: makeConfig('pr'),
      taskTitle: 'A Task Without An Override'
    })

    expect(mockCreatePullRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        body: `Created by Shopfloor run ${runId}`
      })
    )
    expect(mockCreatePullRequest).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.not.stringContaining('Rule overrides') })
    )
  })

  it('throws a specific error when GitHub is not connected, instead of falling back silently', async () => {
    setupExecFileMockSequence([
      { stdout: '' },
      { error: Object.assign(new Error('exit code 1'), { code: 1 }) },
      { stdout: '' },
      { stdout: '' },
      { stdout: 'git@github.com:owner/repo.git\n' },
      { stdout: 'refs/remotes/origin/main\n' }
    ])
    const { GithubOutputError } = await vi.importActual<typeof import('../integrations/github')>(
      '../integrations/github'
    )
    mockCreatePullRequest.mockRejectedValue(
      new GithubOutputError('GitHub is not connected.', 'not_connected')
    )

    await expect(
      writeBranchOutput({
        db,
        projectPath: '/tmp/proj',
        runId,
        worktreePath: '/tmp/wt',
        branchName: 'shopfloor/run-nogh',
        config: makeConfig('pr'),
        taskTitle: 'Some Task'
      })
    ).rejects.toThrow(GithubOutputError)
  })

  it('throws a specific error when no GitHub repo is configured', async () => {
    setupExecFileMockSequence([
      { stdout: '' },
      { error: Object.assign(new Error('exit code 1'), { code: 1 }) },
      { stdout: '' },
      { stdout: '' },
      { stdout: 'git@github.com:owner/repo.git\n' }
    ])

    await expect(
      writeBranchOutput({
        db,
        projectPath: '/tmp/proj',
        runId,
        worktreePath: '/tmp/wt',
        branchName: 'shopfloor/run-norepo',
        config: makeConfig('pr', null),
        taskTitle: 'Some Task'
      })
    ).rejects.toThrow(/No GitHub repo is configured/)
    expect(mockCreatePullRequest).not.toHaveBeenCalled()
  })

  // ---- GitLab URL parsing ---------------------------------------------------

  it('reports a network failure as a pull request problem, and still records the pushed branch', async () => {
    setupExecFileMockSequence([
      { stdout: '' },
      { error: Object.assign(new Error('exit code 1'), { code: 1 }) },
      { stdout: '' },
      { stdout: '' }, // git push
      { stdout: 'git@github.com:owner/repo.git\n' },
      { stdout: 'refs/remotes/origin/main\n' }
    ])
    mockCreatePullRequest.mockRejectedValue(new TypeError('fetch failed'))

    await expect(
      writeBranchOutput({
        db,
        projectPath: '/tmp/proj',
        runId,
        worktreePath: '/tmp/wt',
        branchName: 'shopfloor/run-offline',
        config: makeConfig('pr'),
        taskTitle: 'Some Task'
      })
    ).rejects.toMatchObject({ name: 'Error', reason: 'api_error', message: 'fetch failed' })
    expect(db.prepare('SELECT branch_name FROM runs WHERE id = ?').get(runId)).toEqual({
      branch_name: 'shopfloor/run-offline'
    })
  })

  it('GitLab URL parsing works correctly in branch mode', async () => {
    setupExecFileMockSequence([
      { stdout: '' }, // git add -A
      { error: Object.assign(new Error('exit code 1'), { code: 1 }) }, // git diff --staged --quiet (has changes)
      { stdout: '' }, // git commit
      { stdout: '' }, // git push
      { stdout: 'git@gitlab.com:mygroup/myproject.git\n' } // git remote get-url
    ])

    const result = await writeBranchOutput({
      db,
      projectPath: '/tmp/proj',
      runId,
      worktreePath: '/tmp/wt',
      branchName: 'shopfloor/run-gl',
      config: makeConfig('branch'),
      taskTitle: 'GitLab Task'
    })

    expect(result.branchUrl).toBe(
      'https://gitlab.com/mygroup/myproject/-/tree/shopfloor/run-gl'
    )
  })
})
