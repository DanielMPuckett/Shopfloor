import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'
import { failInterruptedRuns, recordPauseResolved, recordPauseStart } from '../pipeline/run-concurrency-service'
import { recordRunMerge } from '../game/held-after-merge'
import { deleteTask, listTasks, updateTask } from '../tasks/task-status'

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))

let db: Database.Database

beforeEach(() => {
  db = getDatabase(':memory:')
  db.prepare("INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p', 'p', '/p', 0, 0)").run()
  db.prepare("INSERT INTO tasks (id, project_id, title, created_at, updated_at) VALUES ('t', 'p', 't', 5, 5)").run()
})
afterEach(() => db.close())

const addRun = (id: string, status: string, more: { stopped?: number; started?: number; completed?: number } = {}): void => {
  db.prepare("INSERT INTO runs (id, task_id, status, stopped, started_at, completed_at) VALUES (?, 't', ?, ?, ?, ?)").run(
    id, status, more.stopped ?? 0, more.started ?? null, more.completed ?? null
  )
}
const status = (): string => listTasks(db, 'p')[0].status

describe("a task's status", () => {
  it('is waiting before its first run', () => expect(status()).toBe('waiting'))

  it.each([
    ['queued', 'waiting'],
    ['pending', 'waiting'],
    ['running', 'running'],
    ['success', 'done'],
    ['failed', 'failed']
  ])('comes from its run (%s: %s)', (run, expected) => {
    addRun('r1', run)
    expect(status()).toBe(expected)
  })

  it('tells a run that a person stopped from one that failed', () => {
    addRun('r1', 'failed', { stopped: 1 })
    expect(status()).toBe('stopped')
  })

  it('needs a person only while a question is open', () => {
    addRun('r1', 'running')
    recordPauseStart(db, 'r1', 'check', 'human-gate')
    expect(status()).toBe('needs-you')
    recordPauseResolved(db, 'r1', 'check', 'approve')
    expect(status()).toBe('running')
  })

  it('follows the latest run only', () => {
    addRun('r1', 'failed')
    addRun('r2', 'success')
    expect(status()).toBe('done')
    addRun('r3', 'queued')
    expect(status()).toBe('waiting')
  })

  it('is failed after the app closed during a run, also one that waited for a person', () => {
    addRun('r1', 'running')
    recordPauseStart(db, 'r1', 'check', 'human-gate')
    failInterruptedRuns(db, 'p')
    expect(status()).toBe('failed')
  })

  it('comes with the time the run last changed it', () => {
    expect(listTasks(db, 'p')[0].updatedAt).toBe(5)
    addRun('r1', 'success', { started: 10, completed: 20 })
    expect(listTasks(db, 'p')[0].updatedAt).toBe(20)
  })
})

describe("a task's column on the board", () => {
  const stage = (): string => listTasks(db, 'p')[0].stage
  const set = (columns: string, id = 'r1'): void => void db.prepare(`UPDATE runs SET ${columns} WHERE id = ?`).run(id)

  it('moves with its run', () => {
    expect(stage()).toBe('backlog')
    addRun('r1', 'queued')
    expect(stage()).toBe('running')
    set("status = 'running'")
    expect(stage()).toBe('running')
    recordPauseStart(db, 'r1', 'check', 'human-gate')
    expect(stage()).toBe('needs-you')
    recordPauseResolved(db, 'r1', 'check', 'approve')
    set("status = 'success', completed_at = 20, branch_name = 'b'")
    expect(stage()).toBe('in-review')
    recordRunMerge(db, 'r1', 'abc')
    expect(stage()).toBe('done')
  })

  it.each([
    ["status = 'failed'", 'needs-you'],
    ["status = 'failed', stopped = 1", 'backlog'],
    ["status = 'success', no_changes = 1", 'needs-you'],
    ["status = 'success'", 'done']
  ])('after a run with %s is %s', (columns, expected) => {
    addRun('r1', 'running')
    set(columns)
    expect(stage()).toBe(expected)
  })

  it('is where a person put it, until a run changes something again', () => {
    updateTask(db, 't', { stage: 'in-review' })
    expect(stage()).toBe('in-review')
    addRun('r1', 'running')
    expect(stage()).toBe('running')
    expect(() => updateTask(db, 't', { stage: 'done' })).toThrow(/Stop the run/)
    set("status = 'failed', completed_at = 20")
    expect(stage()).toBe('in-review')
    updateTask(db, 't', { stage: 'done', anyway: true })
    expect(stage()).toBe('done')
    addRun('r2', 'failed', { completed: Date.now() + 1000 })
    expect(stage()).toBe('needs-you')
  })

  it('stays when only the text changes', () => {
    expect(updateTask(db, 't', { title: ' New ', description: 'More' })).toMatchObject({ title: 'New', description: 'More', stage: 'backlog' })
    expect(() => updateTask(db, 't', { title: ' ' })).toThrow(/title/)
  })

  it('only a task that never ran can be deleted', () => {
    addRun('r1', 'failed')
    expect(() => deleteTask(db, '/p', 't')).toThrow(/has runs/)
    db.prepare('DELETE FROM runs').run()
    deleteTask(db, '/p', 't')
    expect(listTasks(db, 'p')).toEqual([])
  })
})
