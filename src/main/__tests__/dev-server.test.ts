import { defined } from '../../shared/testing/defined'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'events'
import { getDatabase } from '../db/database'
import type Database from 'better-sqlite3'
import type { ShopfloorConfig } from '../../shared/pipeline-types'

// ---------------------------------------------------------------------------
// Mock child_process.spawn with a controllable fake ChildProcess
// ---------------------------------------------------------------------------

class FakeChildProcess extends EventEmitter {
  pid: number | undefined = 4242
  kill = vi.fn()
  stdout = new EventEmitter()
  stderr = new EventEmitter()
}

let lastChild: FakeChildProcess | undefined
const mockSpawn = vi.fn((..._args: unknown[]) => {
  lastChild = new FakeChildProcess()
  return lastChild
})

vi.mock('child_process', () => ({
  spawn: (...args: unknown[]) => mockSpawn(...args)
}))

import {
  startDevServer,
  stopDevServer,
  getDevServerSession,
  getDevServerOutputBuffer,
  watchDevServerOutput,
  unwatchDevServerOutput,
  getDevServerStatus
} from '../worktree/dev-server'

function makeConfig(start?: { unix?: string; windows?: string }): ShopfloorConfig {
  return {
    version: 1,
    project: { name: 'test', max_worktrees: 2, output: { mode: 'local' } },
    pipelines: { default: { steps: [] } },
    gates: {},
    environment: {
      ports: [],
      start
    },
    improvement_loop: { dimensions: [], triggers: { manual: true } }
  }
}

function seedWorktreeSession(db: Database.Database): string {
  const projectId = crypto.randomUUID()
  const runId = crypto.randomUUID()
  const taskId = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(projectId, 'test-project', `/tmp/test-project-${projectId}`, now, now)
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
     VALUES (?, ?, 'task', '', 'pending', ?, ?)`
  ).run(taskId, projectId, now, now)
  db.prepare(`INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'pending')`).run(runId, taskId)
  const worktreeSessionId = crypto.randomUUID()
  db.prepare(
    `INSERT INTO worktree_sessions (id, run_id, project_id, path, branch, port_assignments, status, started_at)
     VALUES (?, ?, ?, '/tmp/wt', 'branch', '{}', 'active', ?)`
  ).run(worktreeSessionId, runId, projectId, now)
  return worktreeSessionId
}

describe('startDevServer / stopDevServer', () => {
  let db: Database.Database

  beforeEach(() => {
    db = getDatabase(':memory:')
    mockSpawn.mockClear()
    lastChild = undefined
    // Normalize platform-specific start command resolution for the test:
    // always use `start.unix` by spying the platform check is overkill —
    // instead, provide both so either branch has a script configured.
  })

  afterEach(() => {
    db.close()
  })

  it('returns null when no start command is configured for this platform', () => {
    const worktreeSessionId = seedWorktreeSession(db)
    const handle = startDevServer({
      db,
      worktreeSessionId,
      worktreePath: '/tmp/wt',
      config: makeConfig(undefined),
      baseEnv: {}
    })
    expect(handle).toBeNull()
    expect(mockSpawn).not.toHaveBeenCalled()
  })

  it('assigns an isolated port and returns a stoppable, queryable handle', () => {
    const worktreeSessionId = seedWorktreeSession(db)
    const handle = startDevServer({
      db,
      worktreeSessionId,
      worktreePath: '/tmp/wt',
      config: makeConfig({ unix: 'npm run dev', windows: 'npm run dev' }),
      baseEnv: { SHOPFLOOR_DB_PATH: '/tmp/wt/.shopfloor/dev.db' }
    })

    expect(handle).not.toBeNull()
    expect(mockSpawn).toHaveBeenCalledTimes(1)
    expect(typeof defined(handle).port).toBe('number')
    expect(defined(handle).pid).toBe(4242)

    // Queryable: the DB row reflects the running session
    const session = getDevServerSession(db, worktreeSessionId)
    expect(session).not.toBeNull()
    expect(defined(session).port).toBe(defined(handle).port)

    const row = db
      .prepare('SELECT status, pid FROM dev_server_sessions WHERE id = ?')
      .get(defined(handle).id) as { status: string; pid: number }
    expect(row.status).toBe('running')
    expect(row.pid).toBe(4242)

    // Stoppable: stopDevServer kills the tracked child and updates the row
    stopDevServer(db, worktreeSessionId)
    expect(defined(lastChild).kill).toHaveBeenCalledTimes(1)

    const stoppedRow = db
      .prepare('SELECT status, stopped_at FROM dev_server_sessions WHERE id = ?')
      .get(defined(handle).id) as { status: string; stopped_at: number | null }
    expect(stoppedRow.status).toBe('stopped')
    expect(stoppedRow.stopped_at).toBeGreaterThan(0)
  })

  it('isolates ports across two concurrently active dev servers', () => {
    const wt1 = seedWorktreeSession(db)
    const wt2 = seedWorktreeSession(db)
    const config = makeConfig({ unix: 'npm run dev', windows: 'npm run dev' })

    const handle1 = startDevServer({ db, worktreeSessionId: wt1, worktreePath: '/tmp/wt1', config, baseEnv: {} })
    const handle2 = startDevServer({ db, worktreeSessionId: wt2, worktreePath: '/tmp/wt2', config, baseEnv: {} })

    expect(defined(handle1).port).not.toBe(defined(handle2).port)
  })

  it('marks the session crashed if the process exits without an explicit stop', () => {
    const worktreeSessionId = seedWorktreeSession(db)
    const handle = startDevServer({
      db,
      worktreeSessionId,
      worktreePath: '/tmp/wt',
      config: makeConfig({ unix: 'npm run dev', windows: 'npm run dev' }),
      baseEnv: {}
    })

    defined(lastChild).emit('exit', 1, null)

    const row = db
      .prepare('SELECT status FROM dev_server_sessions WHERE id = ?')
      .get(defined(handle).id) as { status: string }
    expect(row.status).toBe('crashed')
  })

  it('stopDevServer is a no-op when no dev server was started for the worktree', () => {
    const worktreeSessionId = seedWorktreeSession(db)
    expect(() => stopDevServer(db, worktreeSessionId)).not.toThrow()
    expect(getDevServerSession(db, worktreeSessionId)).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// M4-08: stdout/stderr capture + scrollback buffer + watch/unwatch
// ---------------------------------------------------------------------------

describe('dev-server stdout/stderr capture (M4-08)', () => {
  let db: Database.Database

  beforeEach(() => {
    db = getDatabase(':memory:')
    mockSpawn.mockClear()
    lastChild = undefined
  })

  afterEach(() => {
    db.close()
  })

  it('buffers stdout and stderr chunks, in order, tagged by stream', () => {
    const worktreeSessionId = seedWorktreeSession(db)
    startDevServer({
      db,
      worktreeSessionId,
      worktreePath: '/tmp/wt',
      config: makeConfig({ unix: 'npm run dev', windows: 'npm run dev' }),
      baseEnv: {}
    })

    defined(lastChild).stdout.emit('data', Buffer.from('server starting\n'))
    defined(lastChild).stderr.emit('data', Buffer.from('a warning\n'))
    defined(lastChild).stdout.emit('data', Buffer.from('server ready\n'))

    const buffer = getDevServerOutputBuffer(worktreeSessionId)
    expect(buffer.map((c) => [c.stream, c.data])).toEqual([
      ['stdout', 'server starting\n'],
      ['stderr', 'a warning\n'],
      ['stdout', 'server ready\n']
    ])
  })

  it('caps the scrollback buffer so it never grows unbounded', () => {
    const worktreeSessionId = seedWorktreeSession(db)
    startDevServer({
      db,
      worktreeSessionId,
      worktreePath: '/tmp/wt',
      config: makeConfig({ unix: 'npm run dev', windows: 'npm run dev' }),
      baseEnv: {}
    })

    for (let i = 0; i < 600; i++) {
      defined(lastChild).stdout.emit('data', Buffer.from(`line ${i}\n`))
    }

    const buffer = getDevServerOutputBuffer(worktreeSessionId)
    expect(buffer.length).toBeLessThanOrEqual(500)
    // Oldest chunks were dropped — the buffer ends with the most recent line.
    expect(buffer[buffer.length - 1].data).toBe('line 599\n')
  })

  it('starting a new session for the same worktree clears the previous scrollback', () => {
    const worktreeSessionId = seedWorktreeSession(db)
    const config = makeConfig({ unix: 'npm run dev', windows: 'npm run dev' })

    startDevServer({ db, worktreeSessionId, worktreePath: '/tmp/wt', config, baseEnv: {} })
    defined(lastChild).stdout.emit('data', Buffer.from('first run output\n'))
    expect(getDevServerOutputBuffer(worktreeSessionId)).toHaveLength(1)

    startDevServer({ db, worktreeSessionId, worktreePath: '/tmp/wt', config, baseEnv: {} })
    expect(getDevServerOutputBuffer(worktreeSessionId)).toHaveLength(0)
  })

  it('watchDevServerOutput streams live chunks to the subscriber as they arrive', () => {
    const worktreeSessionId = seedWorktreeSession(db)
    startDevServer({
      db,
      worktreeSessionId,
      worktreePath: '/tmp/wt',
      config: makeConfig({ unix: 'npm run dev', windows: 'npm run dev' }),
      baseEnv: {}
    })

    const received: Array<{ stream: string; data: string }> = []
    watchDevServerOutput(worktreeSessionId, (chunk) => received.push(chunk))

    defined(lastChild).stdout.emit('data', Buffer.from('watched output\n'))
    expect(received).toEqual([{ stream: 'stdout', data: 'watched output\n', at: expect.any(Number) }])

    unwatchDevServerOutput(worktreeSessionId)
    defined(lastChild).stdout.emit('data', Buffer.from('unwatched output\n'))
    // No new entries — the unsubscribed listener stopped receiving chunks.
    expect(received).toHaveLength(1)
  })

  it('unwatchDevServerOutput is a no-op when nothing is watching', () => {
    const worktreeSessionId = seedWorktreeSession(db)
    expect(() => unwatchDevServerOutput(worktreeSessionId)).not.toThrow()
  })
})

// ---------------------------------------------------------------------------
// M4-07: live-preview status query
// ---------------------------------------------------------------------------

describe('getDevServerStatus (M4-07)', () => {
  let db: Database.Database

  beforeEach(() => {
    db = getDatabase(':memory:')
    mockSpawn.mockClear()
    lastChild = undefined
  })

  afterEach(() => {
    db.close()
  })

  it('returns null when no dev-server session has ever been recorded for the worktree', () => {
    const worktreeSessionId = seedWorktreeSession(db)
    expect(getDevServerStatus(db, worktreeSessionId)).toBeNull()
  })

  // AC #1 (live-preview iframe correctly loads content from the dev
  // server's assigned port once running): the status this ticket's IPC
  // exposes to the renderer must report the same port `startDevServer`
  // assigned, and `running: true` only once the process is actually up —
  // this is what the preview pane uses to decide whether the iframe should
  // load at all.
  it('reports port and running:true once the dev server is running', () => {
    const worktreeSessionId = seedWorktreeSession(db)
    const handle = startDevServer({
      db,
      worktreeSessionId,
      worktreePath: '/tmp/wt',
      config: makeConfig({ unix: 'npm run dev', windows: 'npm run dev' }),
      baseEnv: {}
    })

    const status = getDevServerStatus(db, worktreeSessionId)
    expect(status).not.toBeNull()
    expect(defined(status).port).toBe(defined(handle).port)
    expect(defined(status).pid).toBe(4242)
    expect(defined(status).running).toBe(true)
  })

  it('reports running:false (while still reporting the last-known port/pid) after the dev server stops', () => {
    const worktreeSessionId = seedWorktreeSession(db)
    const handle = startDevServer({
      db,
      worktreeSessionId,
      worktreePath: '/tmp/wt',
      config: makeConfig({ unix: 'npm run dev', windows: 'npm run dev' }),
      baseEnv: {}
    })

    stopDevServer(db, worktreeSessionId)

    const status = getDevServerStatus(db, worktreeSessionId)
    expect(status).not.toBeNull()
    expect(defined(status).port).toBe(defined(handle).port)
    expect(defined(status).running).toBe(false)
  })

  it('reports running:false after the process crashes', () => {
    const worktreeSessionId = seedWorktreeSession(db)
    startDevServer({
      db,
      worktreeSessionId,
      worktreePath: '/tmp/wt',
      config: makeConfig({ unix: 'npm run dev', windows: 'npm run dev' }),
      baseEnv: {}
    })

    defined(lastChild).emit('exit', 1, null)

    const status = getDevServerStatus(db, worktreeSessionId)
    expect(defined(status).running).toBe(false)
  })
})
