import { describe, it, expect, vi } from 'vitest'
import { getDatabase } from '../db/database'
import {
  DEFAULT_RUN_LIMIT,
  setRunLimit,
  getRunLimit,
  recordFileTouch,
  getFileTouchesByPath,
  getFileTouchesForRun,
  countActiveRunsForProject,
  isRunNonTerminal,
  getOldestQueuedRunForProject,
  runExclusiveForFile,
  recordPauseStart,
  recordPauseResolved,
  getActivePausesForProject,
  getPausesForRun
} from '../pipeline/run-concurrency-service'

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => ':memory:')
  }
}))

function makeDbWithRun(runId: string) {
  const db = getDatabase(':memory:')
  const now = Date.now()
  const projectId = crypto.randomUUID()
  const taskId = crypto.randomUUID()
  db.prepare(
    'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(projectId, 'proj', '/tmp/proj', now, now)
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, status, created_at, updated_at)
     VALUES (?, ?, 'Task', 'pending', ?, ?)`
  ).run(taskId, projectId, now, now)
  db.prepare(`INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'pending')`).run(runId, taskId)
  return db
}

describe('run limit setting', () => {
  it('returns the default when never set', () => {
    const db = getDatabase(':memory:')
    expect(getRunLimit(db)).toBe(DEFAULT_RUN_LIMIT)
    db.close()
  })

  it('persists and reads back a set limit', () => {
    const db = getDatabase(':memory:')
    setRunLimit(db, 3)
    expect(getRunLimit(db)).toBe(3)
    db.close()
  })

  it('overwrites a previously set limit', () => {
    const db = getDatabase(':memory:')
    setRunLimit(db, 3)
    setRunLimit(db, 5)
    expect(getRunLimit(db)).toBe(5)
    db.close()
  })

  it('falls back to the default for a corrupt stored value', () => {
    const db = getDatabase(':memory:')
    db.prepare(`INSERT INTO settings (key, value) VALUES ('run_limit', 'not-a-number')`).run()
    expect(getRunLimit(db)).toBe(DEFAULT_RUN_LIMIT)
    db.close()
  })
})

describe('queued run status', () => {
  it('accepts queued as a run status alongside existing statuses', () => {
    const runId = crypto.randomUUID()
    const db = makeDbWithRun(runId)

    db.prepare(`UPDATE runs SET status = 'queued' WHERE id = ?`).run(runId)

    const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as {
      status: string
    }
    expect(row.status).toBe('queued')

    db.close()
  })
})

describe('recordFileTouch', () => {
  it('inserts a row and returns it', () => {
    const runId = crypto.randomUUID()
    const db = makeDbWithRun(runId)

    const result = recordFileTouch(db, runId, 'src/main/foo.ts')

    expect(result.runId).toBe(runId)
    expect(result.filePath).toBe('src/main/foo.ts')
    expect(result.id).toBeTruthy()
    expect(result.touchedAt).toBeGreaterThan(0)

    db.close()
  })

  it('allows the same run to touch the same file more than once', () => {
    const runId = crypto.randomUUID()
    const db = makeDbWithRun(runId)

    recordFileTouch(db, runId, 'src/main/foo.ts')
    recordFileTouch(db, runId, 'src/main/foo.ts')

    expect(getFileTouchesForRun(db, runId)).toHaveLength(2)

    db.close()
  })
})

describe('getFileTouchesByPath', () => {
  it('returns touches across runs for a given file path, oldest first', () => {
    const runId = crypto.randomUUID()
    const otherRunId = crypto.randomUUID()
    const db = makeDbWithRun(runId)
    db.prepare(
      `INSERT INTO runs (id, task_id, status) VALUES (?, (SELECT task_id FROM runs WHERE id = ?), 'pending')`
    ).run(otherRunId, runId)

    recordFileTouch(db, runId, 'src/shared/overlap.ts')
    recordFileTouch(db, otherRunId, 'src/shared/overlap.ts')
    recordFileTouch(db, runId, 'src/shared/other.ts')

    const touches = getFileTouchesByPath(db, 'src/shared/overlap.ts')

    expect(touches).toHaveLength(2)
    expect(touches.map((t) => t.runId)).toEqual([runId, otherRunId])

    db.close()
  })

  it('returns an empty array for a file never touched', () => {
    const db = getDatabase(':memory:')
    expect(getFileTouchesByPath(db, 'src/shared/never.ts')).toEqual([])
    db.close()
  })
})

describe('getFileTouchesForRun', () => {
  it('returns only touches for the given run, oldest first', () => {
    const runId = crypto.randomUUID()
    const otherRunId = crypto.randomUUID()
    const db = makeDbWithRun(runId)
    db.prepare(
      `INSERT INTO runs (id, task_id, status) VALUES (?, (SELECT task_id FROM runs WHERE id = ?), 'pending')`
    ).run(otherRunId, runId)

    recordFileTouch(db, runId, 'a.ts')
    recordFileTouch(db, runId, 'b.ts')
    recordFileTouch(db, otherRunId, 'c.ts')

    const touches = getFileTouchesForRun(db, runId)

    expect(touches).toHaveLength(2)
    expect(touches.map((t) => t.filePath)).toEqual(['a.ts', 'b.ts'])

    db.close()
  })
})

describe('run_file_touches cascade delete', () => {
  it('removes touches when the referenced run is deleted', () => {
    const runId = crypto.randomUUID()
    const db = makeDbWithRun(runId)
    recordFileTouch(db, runId, 'a.ts')

    db.prepare('DELETE FROM runs WHERE id = ?').run(runId)

    expect(getFileTouchesForRun(db, runId)).toEqual([])
    db.close()
  })
})

// ---------------------------------------------------------------------------
// M3-02: run-limit enforcement + queueing
// ---------------------------------------------------------------------------

function makeDbWithProject() {
  const db = getDatabase(':memory:')
  const now = Date.now()
  const projectId = crypto.randomUUID()
  db.prepare('INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    projectId,
    'proj',
    '/tmp/proj',
    now,
    now
  )
  return { db, projectId }
}

function insertTask(db: ReturnType<typeof getDatabase>, projectId: string): string {
  const taskId = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, status, created_at, updated_at) VALUES (?, ?, 'Task', 'pending', ?, ?)`
  ).run(taskId, projectId, now, now)
  return taskId
}

function insertRun(db: ReturnType<typeof getDatabase>, taskId: string, status: string): string {
  const runId = crypto.randomUUID()
  db.prepare(`INSERT INTO runs (id, task_id, status) VALUES (?, ?, ?)`).run(runId, taskId, status)
  return runId
}

describe('countActiveRunsForProject', () => {
  it('counts only pending/running runs, not queued or terminal ones', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    insertRun(db, taskId, 'pending')
    insertRun(db, taskId, 'running')
    insertRun(db, taskId, 'queued')
    insertRun(db, taskId, 'success')
    insertRun(db, taskId, 'failed')

    expect(countActiveRunsForProject(db, projectId)).toBe(2)
    db.close()
  })

  it('returns 0 for a project with no runs', () => {
    const { db, projectId } = makeDbWithProject()
    expect(countActiveRunsForProject(db, projectId)).toBe(0)
    db.close()
  })

  it('never counts another project\'s runs', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    insertRun(db, taskId, 'running')

    const otherProjectId = crypto.randomUUID()
    db.prepare('INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
      otherProjectId,
      'other',
      '/tmp/other',
      Date.now(),
      Date.now()
    )
    const otherTaskId = insertTask(db, otherProjectId)
    insertRun(db, otherTaskId, 'running')

    expect(countActiveRunsForProject(db, projectId)).toBe(1)
    db.close()
  })
})

describe('isRunNonTerminal', () => {
  it('treats pending/running/queued as non-terminal', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    expect(isRunNonTerminal(db, insertRun(db, taskId, 'pending'))).toBe(true)
    expect(isRunNonTerminal(db, insertRun(db, taskId, 'running'))).toBe(true)
    expect(isRunNonTerminal(db, insertRun(db, taskId, 'queued'))).toBe(true)
    db.close()
  })

  it('treats success/failed as terminal', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    expect(isRunNonTerminal(db, insertRun(db, taskId, 'success'))).toBe(false)
    expect(isRunNonTerminal(db, insertRun(db, taskId, 'failed'))).toBe(false)
    db.close()
  })

  it('treats an unknown run id as non-active (false), not a crash', () => {
    const db = getDatabase(':memory:')
    expect(isRunNonTerminal(db, crypto.randomUUID())).toBe(false)
    db.close()
  })
})

describe('getOldestQueuedRunForProject', () => {
  it('returns the oldest queued run for the project, by insertion order', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    insertRun(db, taskId, 'running')
    const firstQueued = insertRun(db, taskId, 'queued')
    insertRun(db, taskId, 'queued')

    const next = getOldestQueuedRunForProject(db, projectId)
    expect(next?.runId).toBe(firstQueued)
    expect(next?.taskId).toBe(taskId)
    db.close()
  })

  it('returns undefined when nothing is queued', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    insertRun(db, taskId, 'running')

    expect(getOldestQueuedRunForProject(db, projectId)).toBeUndefined()
    db.close()
  })
})

describe('runExclusiveForFile', () => {
  it('serializes concurrent calls for the same path so they never interleave', async () => {
    const order: string[] = []
    const callA = runExclusiveForFile('same.txt', async () => {
      order.push('a-start')
      await new Promise((resolve) => setTimeout(resolve, 20))
      order.push('a-end')
    })
    const callB = runExclusiveForFile('same.txt', async () => {
      order.push('b-start')
      await new Promise((resolve) => setTimeout(resolve, 5))
      order.push('b-end')
    })

    await Promise.all([callA, callB])
    expect(order).toEqual(['a-start', 'a-end', 'b-start', 'b-end'])
  })

  it('runs calls for different paths independently (no cross-path serialization)', async () => {
    const order: string[] = []
    const callA = runExclusiveForFile('path-a.txt', async () => {
      order.push('a-start')
      await new Promise((resolve) => setTimeout(resolve, 20))
      order.push('a-end')
    })
    const callB = runExclusiveForFile('path-b.txt', async () => {
      order.push('b-start')
      order.push('b-end')
    })

    await Promise.all([callA, callB])
    // b (different path) finishes well before a, since they don't share a queue.
    expect(order.indexOf('b-end')).toBeLessThan(order.indexOf('a-end'))
  })

  it('never lets one path\'s rejection poison a later call on the same path', async () => {
    await expect(
      runExclusiveForFile('flaky.txt', async () => {
        throw new Error('boom')
      })
    ).rejects.toThrow('boom')

    const result = await runExclusiveForFile('flaky.txt', async () => 'ok')
    expect(result).toBe('ok')
  })
})

// ---------------------------------------------------------------------------
// M3-07b: persisted pause state (storage only — not wired into runner.ts yet)
// ---------------------------------------------------------------------------

describe('recordPauseStart', () => {
  it('inserts an active (unresolved) pause row and returns it', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    const runId = insertRun(db, taskId, 'running')

    const pause = recordPauseStart(db, runId, 'build', 'human-gate', { prompt: 'ok?' })

    expect(pause.runId).toBe(runId)
    expect(pause.stepName).toBe('build')
    expect(pause.gateKind).toBe('human-gate')
    expect(pause.contextJson).toBe(JSON.stringify({ prompt: 'ok?' }))
    expect(pause.resolvedAt).toBeNull()
    expect(pause.createdAt).toBeGreaterThan(0)

    db.close()
  })

  it('defaults context to an empty object when omitted', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    const runId = insertRun(db, taskId, 'running')

    const pause = recordPauseStart(db, runId, 'build', 'judgment-call')
    expect(pause.contextJson).toBe('{}')

    db.close()
  })
})

describe('recordPauseResolved', () => {
  it('marks the active pause for a run/step as resolved', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    const runId = insertRun(db, taskId, 'running')
    recordPauseStart(db, runId, 'build', 'human-gate')

    const resolved = recordPauseResolved(db, runId, 'build')
    expect(resolved).toBe(true)

    const [pause] = getPausesForRun(db, runId)
    expect(pause.resolvedAt).not.toBeNull()

    db.close()
  })

  it('returns false when no active pause exists for the run/step', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    const runId = insertRun(db, taskId, 'running')

    expect(recordPauseResolved(db, runId, 'build')).toBe(false)

    db.close()
  })

  it('never resolves an already-resolved pause a second time', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    const runId = insertRun(db, taskId, 'running')
    recordPauseStart(db, runId, 'build', 'human-gate')

    expect(recordPauseResolved(db, runId, 'build')).toBe(true)
    expect(recordPauseResolved(db, runId, 'build')).toBe(false)

    db.close()
  })
})

describe('getActivePausesForProject', () => {
  it('returns only unresolved pauses for the project, oldest first', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    const runA = insertRun(db, taskId, 'running')
    const runB = insertRun(db, taskId, 'running')

    recordPauseStart(db, runA, 'build', 'human-gate')
    recordPauseStart(db, runB, 'deploy', 'judgment-call')
    recordPauseStart(db, runA, 'resolved-step', 'risky-action')
    recordPauseResolved(db, runA, 'resolved-step')

    const active = getActivePausesForProject(db, projectId)

    expect(active).toHaveLength(2)
    expect(active.map((p) => p.stepName)).toEqual(['build', 'deploy'])
    expect(active.every((p) => p.resolvedAt === null)).toBe(true)

    db.close()
  })

  it('never includes another project\'s pauses', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    const runId = insertRun(db, taskId, 'running')
    recordPauseStart(db, runId, 'build', 'human-gate')

    const otherProjectId = crypto.randomUUID()
    db.prepare('INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
      otherProjectId,
      'other',
      '/tmp/other',
      Date.now(),
      Date.now()
    )
    const otherTaskId = insertTask(db, otherProjectId)
    const otherRunId = insertRun(db, otherTaskId, 'running')
    recordPauseStart(db, otherRunId, 'build', 'human-gate')

    expect(getActivePausesForProject(db, projectId)).toHaveLength(1)
    expect(getActivePausesForProject(db, otherProjectId)).toHaveLength(1)

    db.close()
  })

  it('returns an empty array for a project with no pauses', () => {
    const { db, projectId } = makeDbWithProject()
    expect(getActivePausesForProject(db, projectId)).toEqual([])
    db.close()
  })
})

describe('run_pauses cascade delete', () => {
  it('removes pauses when the referenced run is deleted', () => {
    const { db, projectId } = makeDbWithProject()
    const taskId = insertTask(db, projectId)
    const runId = insertRun(db, taskId, 'running')
    recordPauseStart(db, runId, 'build', 'human-gate')

    db.prepare('DELETE FROM runs WHERE id = ?').run(runId)

    expect(getPausesForRun(db, runId)).toEqual([])
    db.close()
  })
})
