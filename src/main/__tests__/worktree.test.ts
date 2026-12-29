import { defined } from '../../shared/testing/defined'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'events'
import { getDatabase } from '../db/database'
import type Database from 'better-sqlite3'

// ---------------------------------------------------------------------------
// Mock electron so the module loads without a running Electron process
// ---------------------------------------------------------------------------
vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => ':memory:')
  }
}))

// ---------------------------------------------------------------------------
// Mock child_process.execFile and .spawn (the latter for dev-server.ts,
// which manager.ts composes into its cleanup())
// ---------------------------------------------------------------------------
const mockExecFile = vi.fn()

class FakeChildProcess extends EventEmitter {
  pid: number | undefined = 5151
  kill = vi.fn()
}
let lastSpawnedChild: FakeChildProcess | undefined
const mockSpawn = vi.fn((..._args: unknown[]) => {
  lastSpawnedChild = new FakeChildProcess()
  return lastSpawnedChild
})

vi.mock('child_process', () => ({
  execFile: (...args: unknown[]) => mockExecFile(...args),
  spawn: (...args: unknown[]) => mockSpawn(...args)
}))

// util.promisify wraps execFile; we need to control the promise resolution.
// By mocking child_process.execFile to accept a callback, promisify will work.
// The mock calls the last argument (callback) with (null, stdout, stderr).
// execFileAsync is called both with and without an `options` object (e.g.
// the setup/teardown calls pass `{ cwd, env }`, the git calls don't), so the
// callback isn't always the 3rd positional arg — grab whichever argument is
// actually last.
function setupExecFileMock(stdout = ''): void {
  mockExecFile.mockImplementation((...args: unknown[]) => {
    const callback = args[args.length - 1] as (
      err: null,
      out: { stdout: string; stderr: string }
    ) => void
    callback(null, { stdout, stderr: '' })
  })
}

// ---------------------------------------------------------------------------
// Helpers for seeding required parent rows
// ---------------------------------------------------------------------------

function seedProject(db: Database.Database, projectId: string): void {
  const now = Date.now()
  db.prepare(
    'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(projectId, 'test-project', '/tmp/test-project', now, now)
}

function seedRun(db: Database.Database, runId: string, projectId: string): void {
  const taskId = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
     VALUES (?, ?, 'task', '', 'pending', ?, ?)`
  ).run(taskId, projectId, now, now)
  db.prepare(
    `INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'pending')`
  ).run(runId, taskId)
}

// ---------------------------------------------------------------------------
// assignPorts tests
// ---------------------------------------------------------------------------

import { assignPorts } from '../worktree/port-assigner'

describe('assignPorts', () => {
  it('assigns correct ports for sessionIndex 0', () => {
    const result = assignPorts(['web', 'api'], 3100, 0)
    expect(result).toEqual({ web: 3100, api: 3101 })
  })

  it('assigns correct ports for sessionIndex 1', () => {
    const result = assignPorts(['web', 'api'], 3100, 1)
    expect(result).toEqual({ web: 3102, api: 3103 })
  })

  it('handles empty port list', () => {
    const result = assignPorts([], 3100, 0)
    expect(result).toEqual({})
  })

  it('handles single port with higher sessionIndex', () => {
    const result = assignPorts(['db'], 4000, 3)
    expect(result).toEqual({ db: 4003 })
  })
})

// ---------------------------------------------------------------------------
// createWorktree tests
// ---------------------------------------------------------------------------

import { createWorktree, listActiveSessions, cleanupOrphanedSessions, getSessionForRun } from '../worktree/manager'
import { startDevServer, getDevServerSession } from '../worktree/dev-server'
import type { ShopfloorConfig } from '../../shared/pipeline-types'

function makeConfig(
  portNames: string[] = [],
  start?: { unix?: string; windows?: string }
): ShopfloorConfig {
  return {
    version: 1,
    project: { name: 'test', max_worktrees: 2, output: { mode: 'local' } },
    pipelines: { default: { steps: [] } },
    environment: {
      ports: portNames.map((name) => ({ name })),
      start
    },
    improvement_loop: { dimensions: [], triggers: { manual: true } }
  }
}

describe('createWorktree', () => {
  let db: Database.Database
  const projectId = crypto.randomUUID()
  const runId = crypto.randomUUID()
  const projectPath = '/tmp/test-project'

  beforeEach(() => {
    db = getDatabase(':memory:')
    seedProject(db, projectId)
    seedRun(db, runId, projectId)
    mockExecFile.mockReset()
    setupExecFileMock()
  })

  afterEach(() => {
    db.close()
  })

  it('calls git worktree add with the correct arguments', async () => {
    await createWorktree({
      db,
      projectPath,
      projectId,
      runId,
      config: makeConfig()
    })

    const calls = mockExecFile.mock.calls
    const worktreeAddCall = calls.find(
      (c) => Array.isArray(c[1]) && c[1].includes('worktree') && c[1].includes('add')
    )
    expect(worktreeAddCall).toBeDefined()
    if (!worktreeAddCall) return
    const args: string[] = worktreeAddCall[1]
    expect(args[0]).toBe('-C')
    expect(args[1]).toBe(projectPath)
    expect(args[2]).toBe('worktree')
    expect(args[3]).toBe('add')
    expect(args[5]).toBe('-b')
    expect(args[6]).toMatch(/^shopfloor\/run-/)
  })

  it('inserts an active row into worktree_sessions', async () => {
    const handle = await createWorktree({
      db,
      projectPath,
      projectId,
      runId,
      config: makeConfig(['web', 'api'])
    })

    const row = db
      .prepare('SELECT * FROM worktree_sessions WHERE id = ?')
      .get(handle.session.id) as { status: string; port_assignments: string } | undefined

    expect(row).toBeDefined()
    if (!row) return
    expect(row.status).toBe('active')
    const ports = JSON.parse(row.port_assignments) as Record<string, number>
    expect(ports).toHaveProperty('web')
    expect(ports).toHaveProperty('api')
  })

  it('returns a handle with the correct branch name', async () => {
    const handle = await createWorktree({
      db,
      projectPath,
      projectId,
      runId,
      config: makeConfig()
    })

    expect(handle.branch).toMatch(/^shopfloor\/run-/)
    expect(handle.session.status).toBe('active')
  })

  it('passes SHOPFLOOR_DB_PATH (dbPathForWorktree) to the setup script env', async () => {
    const handle = await createWorktree({
      db,
      projectPath,
      projectId,
      runId,
      config: makeConfig([], undefined)
    })

    // Re-run with a setup script configured so we can inspect the env passed.
    mockExecFile.mockReset()
    setupExecFileMock()

    const configWithSetup: ShopfloorConfig = {
      ...makeConfig([]),
      environment: { ports: [], setup: { unix: './setup.sh', windows: 'setup.bat' } }
    }
    const runId2 = crypto.randomUUID()
    seedRun(db, runId2, projectId)
    await createWorktree({ db, projectPath, projectId, runId: runId2, config: configWithSetup })

    const setupCall = mockExecFile.mock.calls.find(
      (c) => c[0] === './setup.sh' || c[0] === 'setup.bat'
    )
    expect(setupCall).toBeDefined()
    const options = setupCall?.[2] as { env?: Record<string, string> } | undefined
    expect(options?.env?.SHOPFLOOR_DB_PATH).toContain('.shopfloor/dev.db')
    void handle
  })
})

// ---------------------------------------------------------------------------
// cleanup tests
// ---------------------------------------------------------------------------

describe('WorktreeHandle.cleanup', () => {
  let db: Database.Database
  const projectId = crypto.randomUUID()
  const runId = crypto.randomUUID()
  const projectPath = '/tmp/test-project'

  beforeEach(() => {
    db = getDatabase(':memory:')
    seedProject(db, projectId)
    seedRun(db, runId, projectId)
    mockExecFile.mockReset()
    setupExecFileMock()
  })

  afterEach(() => {
    db.close()
  })

  it('runs git worktree remove and git branch -D', async () => {
    const handle = await createWorktree({
      db,
      projectPath,
      projectId,
      runId,
      config: makeConfig()
    })

    mockExecFile.mockReset()
    setupExecFileMock()

    await handle.cleanup()

    const calls = mockExecFile.mock.calls
    const removeCall = calls.find(
      (c) => Array.isArray(c[1]) && c[1].includes('remove')
    )
    const deleteCall = calls.find(
      (c) => Array.isArray(c[1]) && c[1].includes('-D')
    )
    expect(removeCall).toBeDefined()
    expect(deleteCall).toBeDefined()
  })

  it('stops a running dev server automatically, alongside (not instead of) the teardown script', async () => {
    const config: ShopfloorConfig = {
      ...makeConfig(),
      environment: {
        ports: [],
        teardown: { unix: './teardown.sh', windows: 'teardown.bat' },
        start: { unix: 'npm run dev', windows: 'npm run dev' }
      }
    }

    const handle = await createWorktree({ db, projectPath, projectId, runId, config })

    const devHandle = startDevServer({
      db,
      worktreeSessionId: handle.session.id,
      worktreePath: handle.path,
      config,
      baseEnv: {}
    })
    expect(devHandle).not.toBeNull()
    expect(mockSpawn).toHaveBeenCalledTimes(1)
    const spawnedChild = lastSpawnedChild
    expect(spawnedChild).toBeDefined()

    mockExecFile.mockReset()
    setupExecFileMock()

    await handle.cleanup()

    // Dev server process was killed
    expect(spawnedChild?.kill).toHaveBeenCalledTimes(1)

    // Its DB row reflects the stop
    const devRow = getDevServerSession(db, handle.session.id)
    expect(devRow).not.toBeNull()
    const rawRow = db
      .prepare('SELECT status FROM dev_server_sessions WHERE id = ?')
      .get(defined(devHandle).id) as { status: string }
    expect(rawRow.status).toBe('stopped')

    // The existing teardown script still ran too — composed, not replaced
    const teardownCall = mockExecFile.mock.calls.find(
      (c) => c[0] === './teardown.sh' || c[0] === 'teardown.bat'
    )
    expect(teardownCall).toBeDefined()

    // And the worktree itself was still removed
    const calls = mockExecFile.mock.calls
    expect(calls.some((c) => Array.isArray(c[1]) && c[1].includes('remove'))).toBe(true)
  })

  it('updates DB row to completed after cleanup', async () => {
    const handle = await createWorktree({
      db,
      projectPath,
      projectId,
      runId,
      config: makeConfig()
    })

    mockExecFile.mockReset()
    setupExecFileMock()

    await handle.cleanup()

    const row = db
      .prepare('SELECT status, completed_at FROM worktree_sessions WHERE id = ?')
      .get(handle.session.id) as { status: string; completed_at: number | null }

    expect(row.status).toBe('completed')
    expect(row.completed_at).toBeGreaterThan(0)
  })
})

// ---------------------------------------------------------------------------
// listActiveSessions tests
// ---------------------------------------------------------------------------

describe('listActiveSessions', () => {
  let db: Database.Database
  const projectId = crypto.randomUUID()

  beforeEach(() => {
    db = getDatabase(':memory:')
    seedProject(db, projectId)
    mockExecFile.mockReset()
    setupExecFileMock()
  })

  afterEach(() => {
    db.close()
  })

  it('returns only active sessions for the given projectId', async () => {
    const runId1 = crypto.randomUUID()
    const runId2 = crypto.randomUUID()
    seedRun(db, runId1, projectId)
    seedRun(db, runId2, projectId)

    const handle1 = await createWorktree({
      db,
      projectPath: '/tmp/test-project',
      projectId,
      runId: runId1,
      config: makeConfig()
    })
    const handle2 = await createWorktree({
      db,
      projectPath: '/tmp/test-project',
      projectId,
      runId: runId2,
      config: makeConfig()
    })

    // Complete handle1
    mockExecFile.mockReset()
    setupExecFileMock()
    await handle1.cleanup()

    const active = listActiveSessions(db, projectId)
    expect(active).toHaveLength(1)
    expect(active[0].id).toBe(handle2.session.id)
    expect(active[0].status).toBe('active')
  })

  it('returns empty array when no active sessions exist', () => {
    const result = listActiveSessions(db, projectId)
    expect(result).toEqual([])
  })

  it('parses portAssignments JSON from DB', async () => {
    const runId = crypto.randomUUID()
    seedRun(db, runId, projectId)

    const handle = await createWorktree({
      db,
      projectPath: '/tmp/test-project',
      projectId,
      runId,
      config: makeConfig(['web', 'api'])
    })

    const sessions = listActiveSessions(db, projectId)
    expect(sessions[0].portAssignments).toEqual(handle.session.portAssignments)
    expect(typeof sessions[0].portAssignments.web).toBe('number')
  })
})

// ---------------------------------------------------------------------------
// getSessionForRun tests (M4-09)
// ---------------------------------------------------------------------------

describe('getSessionForRun', () => {
  let db: Database.Database
  const projectId = crypto.randomUUID()

  beforeEach(() => {
    db = getDatabase(':memory:')
    seedProject(db, projectId)
    mockExecFile.mockReset()
    setupExecFileMock()
  })

  afterEach(() => {
    db.close()
  })

  it('returns the worktree session for a run that has one', async () => {
    const runId = crypto.randomUUID()
    seedRun(db, runId, projectId)

    const handle = await createWorktree({
      db,
      projectPath: '/tmp/test-project',
      projectId,
      runId,
      config: makeConfig()
    })

    const result = getSessionForRun(db, runId)
    expect(result).not.toBeNull()
    expect(result?.id).toBe(handle.session.id)
    expect(result?.path).toBe(handle.path)
    expect(result?.runId).toBe(runId)
  })

  it('returns null for a run that never created a worktree', () => {
    const runId = crypto.randomUUID()
    seedRun(db, runId, projectId)

    expect(getSessionForRun(db, runId)).toBeNull()
  })

  it('does not return another run\'s session', async () => {
    const runId1 = crypto.randomUUID()
    const runId2 = crypto.randomUUID()
    seedRun(db, runId1, projectId)
    seedRun(db, runId2, projectId)

    await createWorktree({ db, projectPath: '/tmp/test-project', projectId, runId: runId1, config: makeConfig() })

    expect(getSessionForRun(db, runId2)).toBeNull()
  })

  it('still finds the session after the worktree is torn down (completed, not deleted)', async () => {
    const runId = crypto.randomUUID()
    seedRun(db, runId, projectId)

    const handle = await createWorktree({
      db,
      projectPath: '/tmp/test-project',
      projectId,
      runId,
      config: makeConfig()
    })

    mockExecFile.mockReset()
    setupExecFileMock()
    await handle.cleanup()

    const result = getSessionForRun(db, runId)
    expect(result).not.toBeNull()
    expect(result?.status).toBe('completed')
  })
})

// ---------------------------------------------------------------------------
// cleanupOrphanedSessions tests
// ---------------------------------------------------------------------------

describe('cleanupOrphanedSessions', () => {
  let db: Database.Database
  const projectPath = '/tmp/test-project'
  const projectId = crypto.randomUUID()

  beforeEach(() => {
    db = getDatabase(':memory:')
    seedProject(db, projectId)
    mockExecFile.mockReset()
  })

  afterEach(() => {
    db.close()
  })

  it('marks sessions as failed when their path is not in git worktree list', async () => {
    // Insert a worktree session manually (bypass foreign key with a known run)
    const runId = crypto.randomUUID()
    seedRun(db, runId, projectId)
    setupExecFileMock()

    const handle = await createWorktree({
      db,
      projectPath,
      projectId,
      runId,
      config: makeConfig()
    })

    // Now simulate git listing a worktree list that does NOT include our path
    mockExecFile.mockImplementation(
      (_cmd: string, _args: string[], _options: object, callback: (err: null, out: { stdout: string; stderr: string }) => void) => {
        callback(null, {
          stdout: 'worktree /some/other/path\nbranch refs/heads/main\n\n',
          stderr: ''
        })
      }
    )

    await cleanupOrphanedSessions(db, projectPath)

    const row = db
      .prepare('SELECT status FROM worktree_sessions WHERE id = ?')
      .get(handle.session.id) as { status: string }
    expect(row.status).toBe('failed')
  })

  it('does not mark sessions as failed when their path exists in the worktree list', async () => {
    const runId = crypto.randomUUID()
    seedRun(db, runId, projectId)
    setupExecFileMock()

    const handle = await createWorktree({
      db,
      projectPath,
      projectId,
      runId,
      config: makeConfig()
    })

    const worktreePath = handle.path

    mockExecFile.mockImplementation(
      (_cmd: string, _args: string[], _options: object, callback: (err: null, out: { stdout: string; stderr: string }) => void) => {
        callback(null, {
          stdout: `worktree ${worktreePath}\nbranch refs/heads/${handle.branch}\n\n`,
          stderr: ''
        })
      }
    )

    await cleanupOrphanedSessions(db, projectPath)

    const row = db
      .prepare('SELECT status FROM worktree_sessions WHERE id = ?')
      .get(handle.session.id) as { status: string }
    expect(row.status).toBe('active')
  })
})
