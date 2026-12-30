import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDatabase } from '../../db/database'
import { ensureProjectRow } from '../../db/project-row'
import { insertTask } from '../insert-task'
import { addSprint, changeSprint, finishSprint, listSprints, placeTask, removeSprint, startSprint } from '../sprints'
import { getTask, listTasks, updateTask } from '../task-status'

let db: Database.Database
let a: string, b: string, c: string
beforeEach(() => {
  db = getDatabase(':memory:')
  ensureProjectRow(db, { id: 'p', name: 'Demo', path: '/demo', created_at: 0, updated_at: 0 } as never)
  ;[c, b, a] = ['C', 'B', 'A'].map((title) => insertTask(db, 'p', { title, description: '' }))
})
afterEach(() => db.close())
const order = (sprint?: string): string => listTasks(db, 'p').filter((t) => t.sprintId === sprint).sort((x, y) => (x.position ?? 0) - (y.position ?? 0)).map((t) => t.title).join('')
const plan = (name: string): { name: string; goal: string; startsOn: null; endsOn: null } => ({ name, goal: '', startsOn: null, endsOn: null })

describe('the order of tasks', () => {
  it('has a new task first, and lets a person choose', () => {
    expect(order()).toBe('ABC')
    placeTask(db, c, { sprint: null, before: a })
    expect(order()).toBe('CAB')
    placeTask(db, c, { sprint: null, before: null })
    expect(order()).toBe('ABC')
    placeTask(db, a, { sprint: null, before: c })
    expect(order()).toBe('BAC')
    insertTask(db, 'p', { title: 'D', description: '' })
    expect(order()).toBe('DBAC')
    expect(() => placeTask(db, a, { sprint: null, before: 'gone' })).toThrow('no longer there')
  })
})

describe('a sprint', () => {
  it('says what was done, and moves the rest', () => {
    const one = addSprint(db, { name: ' One ', goal: 'Light', startsOn: '2026-12-01', endsOn: '2026-12-14' })
    const two = addSprint(db, plan('Two'))
    for (const id of [a, b]) placeTask(db, id, { sprint: one, before: null })
    expect([order(one), order()]).toEqual(['AB', 'C'])
    startSprint(db, one)
    expect(() => startSprint(db, two)).toThrow('Finish "One" first')
    expect(() => removeSprint(db, one)).toThrow('Finish it instead')
    updateTask(db, a, { stage: 'done' })
    finishSprint(db, one, two)
    expect(listSprints(db)[0]).toEqual({ id: one, name: 'One', goal: 'Light', startsOn: '2026-12-01', endsOn: '2026-12-14', state: 'finished', result: { done: [{ id: a, title: 'A' }], moved: [{ id: b, title: 'B' }], to: 'Two' } })
    expect([order(one), order(two), order()]).toEqual(['A', 'B', 'C'])
    expect(() => placeTask(db, c, { sprint: one, before: null })).toThrow('finished')
    startSprint(db, two)
    expect(listSprints(db)[1].startsOn).toMatch(/^\d{4}-\d\d-\d\d$/)
  })

  it('gives its tasks back when it is removed', () => {
    const one = addSprint(db, plan('One'))
    placeTask(db, a, { sprint: one, before: null })
    removeSprint(db, one)
    expect(getTask(db, a)?.sprintId).toBeUndefined()
  })

  it('refuses a plan that makes no sense', () => {
    expect(() => addSprint(db, plan(' '))).toThrow('needs a name')
    expect(() => addSprint(db, { ...plan('x'), startsOn: '2026-02-02', endsOn: '2026-01-01' })).toThrow('before it starts')
    const one = addSprint(db, plan('One'))
    expect(() => changeSprint(db, one, { ...plan('One'), startsOn: 'soon' })).toThrow('2026-12-31')
  })
})
