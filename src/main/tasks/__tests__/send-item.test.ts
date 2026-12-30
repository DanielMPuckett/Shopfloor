import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDatabase } from '../../db/database'
import { insertTask } from '../insert-task'
import { attachSentItem, attachToTask, openItem } from '../task-items'

vi.mock('electron', () => ({ app: { getPath: () => ':memory:' } }))

const from = { tool: 'Packet analyzer', madeBy: 'you', at: '2026-01-01T00:00:00Z' }
const finding = { type: 'finding', value: { title: 'Open door', severity: 'high' } }
let db: Database.Database
let task: string
beforeEach(() => {
  db = getDatabase(':memory:')
  for (const id of ['p', 'other']) db.prepare("INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, 0, 0)").run(id, id, id)
  task = insertTask(db, 'p', { title: 'Fix it', description: '' })
  attachToTask(db, task, [{ id: 'f', name: 'Open door', item: finding, from }])
})
afterEach(() => db.close())

describe('an item that is sent', () => {
  it('opens with its content, or as the task with everything attached', () => {
    expect(openItem(db, task, 'f')).toEqual({ name: 'Open door', item: finding, from, task: { id: task, title: 'Fix it' } })
    expect(openItem(db, task)).toMatchObject({ name: 'Fix it', item: { type: 'task', value: { attachments: [{ name: 'Open door' }] } } })
    expect(openItem(db, task, 'gone')).toBeNull()
    expect(openItem(db, 'gone')).toBeNull()
  })

  it('goes to a new task named after it, and keeps where it came from', () => {
    const { taskId, itemId } = attachSentItem(db, { projectId: 'p', what: { name: 'Open door', item: finding, from } })
    expect(taskId).not.toBe(task)
    expect(openItem(db, taskId, itemId)).toEqual({ name: 'Open door', item: finding, from, task: { id: taskId, title: 'Open door' } })
  })

  it('goes to a task that is there, once', () => {
    const to = insertTask(db, 'p', { title: 'Second', description: '' })
    const send = (): unknown => attachSentItem(db, { projectId: 'p', toTaskId: to, what: { taskId: task, itemId: 'f' } })
    send()
    send()
    expect(openItem(db, to)?.item.value).toMatchObject({ attachments: [{ id: 'f', item: finding }] })
  })

  it('is refused when it is wrong, gone, or for another project, and makes no task', () => {
    const count = (): unknown => db.prepare('SELECT COUNT(*) FROM tasks').pluck().get()
    const before = count()
    expect(() => attachSentItem(db, { projectId: 'p', what: { name: 'x', item: { type: 'finding', value: {} }, from } })).toThrow(`"x" can't be sent`)
    expect(() => attachSentItem(db, { projectId: 'p', what: { taskId: task, itemId: 'gone' } })).toThrow('no longer there')
    expect(() => attachSentItem(db, { projectId: 'other', toTaskId: task, what: { name: 'x', item: finding, from } })).toThrow('This task is no longer there')
    expect(count()).toBe(before)
  })
})
