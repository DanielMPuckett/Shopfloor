import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDatabase } from '../../db/database'
import { ensureProjectRow } from '../../db/project-row'
import { insertTask } from '../insert-task'
import { linkTask, listLinks, reportBug, unlinkTask } from '../task-links'
import { runsOfTask, taskOnGithub } from '../task-work'
import { getTask, listTasks } from '../task-status'

vi.mock('../../providers/keychain', () => ({ loadCredential: async () => 'made-up' }))

let db: Database.Database
let a: string, b: string, c: string
beforeEach(() => {
  db = getDatabase(':memory:')
  ensureProjectRow(db, { id: 'p', name: 'Demo', path: '/demo', created_at: 0, updated_at: 0 } as never)
  ;[a, b, c] = ['A', 'B', 'C'].map((title) => insertTask(db, 'p', { title, description: '' }))
})
afterEach(() => {
  db.close()
  vi.unstubAllGlobals()
})

describe('links between tasks', () => {
  it('are seen from both sides, and taken away from either', () => {
    linkTask(db, a, { taskId: b, kind: 'blocked-by' })
    linkTask(db, a, { taskId: c, kind: 'relates' })
    linkTask(db, c, { taskId: a, kind: 'relates' })
    expect(listLinks(db)).toEqual(new Map([
      [b, [{ taskId: a, kind: 'blocks' }]],
      [a, [{ taskId: b, kind: 'blocked-by' }, { taskId: c, kind: 'relates' }]],
      [c, [{ taskId: a, kind: 'relates' }]]
    ]))
    unlinkTask(db, c, { taskId: a, kind: 'relates' })
    unlinkTask(db, b, { taskId: a, kind: 'blocks' })
    expect(listLinks(db).size).toBe(0)
  })

  it('refuses tasks that would wait for each other', () => {
    linkTask(db, a, { taskId: b, kind: 'blocks' })
    linkTask(db, b, { taskId: c, kind: 'blocks' })
    expect(() => linkTask(db, c, { taskId: a, kind: 'blocks' })).toThrow('waits for this one already')
    expect(() => linkTask(db, a, { taskId: c, kind: 'blocked-by' })).toThrow('waits for this one already')
    expect(() => linkTask(db, a, { taskId: a, kind: 'relates' })).toThrow('itself')
  })

  it('makes a task of a bug', () => {
    const bug = reportBug(db, a, ' Creaks ')
    expect(getTask(db, bug)).toMatchObject({ title: 'Creaks', fields: { type: 'Bug' } })
    expect(listTasks(db, 'p').find((t) => t.id === bug)?.links).toEqual([{ taskId: a, kind: 'bug-of' }])
  })
})

describe('the work of a task', () => {
  it('has its runs, and what GitHub says about them', async () => {
    const run = db.prepare("INSERT INTO runs (id, task_id, status, stopped, started_at, completed_at, branch_name, branch_url, pipeline_name) VALUES (?, ?, ?, ?, 1, 2, ?, ?, 'default')")
    run.run('r1', a, 'failed', 1, null, null)
    run.run('r2', a, 'success', 0, 'shopfloor/run-2', 'https://github.com/me/lamp/tree/shopfloor/run-2')
    expect(runsOfTask(db, a).map((r) => [r.id, r.state])).toEqual([['r2', 'done'], ['r1', 'stopped']])
    expect(getTask(db, a)?.stage).toBe('in-review')

    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url)
      return { ok: true, json: async () => [{ number: 7, title: 'A', html_url: 'https://github.com/me/lamp/pull/7', state: 'closed', draft: false, merged_at: '2026-12-29T00:00:00Z', merge_commit_sha: 'abc' }] }
    })
    expect(await taskOnGithub(db, a)).toEqual([{ kind: 'pull', number: 7, title: 'A', url: 'https://github.com/me/lamp/pull/7', state: 'merged' }])
    expect(asked).toEqual(['https://api.github.com/repos/me/lamp/pulls?state=all&per_page=1&head=me%3Ashopfloor%2Frun-2'])
    // It was merged on GitHub itself, and the task follows
    expect(getTask(db, a)?.stage).toBe('done')
  })

  it('asks nobody about a task that is only here', async () => {
    vi.stubGlobal('fetch', () => { throw new Error('asked') })
    expect(await taskOnGithub(db, a)).toEqual([])
  })
})
