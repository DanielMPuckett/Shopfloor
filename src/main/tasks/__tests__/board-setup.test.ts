import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { plainBoard } from '../../../shared/testing/board'
import { getDatabase } from '../../db/database'
import { ensureProjectRow } from '../../db/project-row'
import { addField, addStage, changeField, changeStage, getBoard, orderFields, orderStages, removeField, removeStage } from '../board-setup'
import { insertTask } from '../insert-task'
import { taskAsItem } from '../task-items'
import { getTask, updateTask } from '../task-status'

let db: Database.Database
let task: string
beforeEach(() => {
  db = getDatabase(':memory:')
  ensureProjectRow(db, { id: 'p', name: 'Demo', path: '/demo', created_at: 0, updated_at: 0 } as never)
  task = insertTask(db, 'p', { title: 'Lamp', description: '' })
})
afterEach(() => db.close())
const stage = (): string | undefined => getTask(db, task)?.stage
const run = (status: string, more: { branch?: string } = {}): void =>
  void db.prepare('INSERT INTO runs (id, task_id, status, started_at, completed_at, branch_name) VALUES (?, ?, ?, 1, ?, ?)').run(`r${Math.random()}`, task, status, Date.now() + 1000, more.branch ?? null)

describe('the stages', () => {
  it('starts as every board was before', () => {
    expect(getBoard(db)).toEqual(plainBoard())
  })

  it('can be added, renamed and put in another order', () => {
    const ready = addStage(db, ' Ready ')
    orderStages(db, ['backlog', ready, 'running', 'needs-you', 'in-review', 'done'])
    changeStage(db, 'needs-you', { name: 'Waiting for me', limit: 2 })
    expect(getBoard(db).stages.map((s) => s.name)).toEqual(['Backlog', 'Ready', 'Running', 'Waiting for me', 'In review', 'Done'])
    expect(updateTask(db, task, { stage: ready }).stage).toBe(ready)
    expect(() => addStage(db, 'ready')).toThrow('There is a stage called "ready" already')
    expect(() => changeStage(db, 'done', { name: ' ' })).toThrow('needs a name')
    expect(getBoard(db).stages[3].limit).toBe(2)
    changeStage(db, 'needs-you', { limit: null })
    expect(getBoard(db).stages[3]).toMatchObject({ name: 'Waiting for me', limit: null })
    expect(() => changeStage(db, 'done', { limit: 0 })).toThrow('whole number')
    // Somebody else added one in the meantime
    expect(() => orderStages(db, ['done'])).toThrow('changed in the meantime')
  })

  it('takes its tasks along when it is removed, and also those that runs put there', () => {
    const ready = addStage(db, 'Ready')
    updateTask(db, task, { stage: ready })
    removeStage(db, ready, 'backlog')
    expect(stage()).toBe('backlog')
    removeStage(db, 'in-review', 'done')
    run('success', { branch: 'b' })
    expect(stage()).toBe('done')
    expect(() => removeStage(db, 'done', 'done')).toThrow('Choose another stage')
    expect(() => updateTask(db, task, { stage: ready })).toThrow('no longer there')
  })

  it('keeps Running for runs, unless other tasks share it', () => {
    expect(() => updateTask(db, task, { stage: 'running' })).toThrow('Only a run puts a task there')
    removeStage(db, 'running', 'backlog')
    updateTask(db, task, { stage: 'done' })
    expect(updateTask(db, task, { stage: 'backlog' }).stage).toBe('backlog')
    run('running')
    expect(stage()).toBe('backlog')
  })
})

describe('the fields', () => {
  it('holds only what fits', () => {
    const size = addField(db, { name: 'Size', kind: 'number', options: [] })
    const due = addField(db, { name: 'Due', kind: 'date', options: [] })
    const area = addField(db, { name: 'Area', kind: 'labels', options: ['Web', ' Phone ', 'Web', ''] })
    expect(updateTask(db, task, { fields: { type: 'Bug', [size]: 3, [due]: '2027-01-31', [area]: ['Phone'] } }).fields).toEqual({ type: 'Bug', [size]: 3, [due]: '2027-01-31', [area]: ['Phone'] })
    expect(() => updateTask(db, task, { title: 'New', fields: { [due]: 'soon' } })).toThrow('Due has to be a date')
    expect(() => updateTask(db, task, { fields: { [area]: ['Desk'] } })).toThrow('Area has no "Desk"')
    // Nothing of a change that failed is kept, and what isn't named stays
    expect(updateTask(db, task, { fields: { [size]: null, [area]: [] } })).toMatchObject({ title: 'Lamp', fields: { type: 'Bug', [due]: '2027-01-31' } })
    expect(getTask(db, task)?.fields).not.toHaveProperty(area)
    // A pipeline gets them by name
    expect(taskAsItem(db, task)?.value).toMatchObject({ fields: { Type: 'Bug', Due: '2027-01-31' } })
  })

  it('loses what is no longer in its list, and everything when it is removed', () => {
    const area = addField(db, { name: 'Area', kind: 'labels', options: ['Web', 'Phone'] })
    updateTask(db, task, { fields: { type: 'Bug', [area]: ['Web', 'Phone'] } })
    changeField(db, area, { options: ['Phone', 'Desk'] })
    changeField(db, 'type', { name: 'Kind', options: ['Idea'] })
    expect(getTask(db, task)?.fields).toEqual({ [area]: ['Phone'] })
    orderFields(db, [area, 'type'])
    expect(getBoard(db).fields.map((f) => f.name)).toEqual(['Area', 'Kind'])
    removeField(db, area)
    expect(getTask(db, task)).not.toHaveProperty('fields')
    expect(() => removeField(db, 'type')).toThrow('this field stays')
  })
})
