import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { TaskItem } from '../../../shared/item-types'
import { getDatabase } from '../../db/database'
import { ensureProjectRow } from '../../db/project-row'
import { recordRunMerge } from '../../game/held-after-merge'
import { changeStage, getBoard, setMove } from '../board-setup'
import { insertTask } from '../insert-task'
import { taskAsItem } from '../task-items'
import { linkTask } from '../task-links'
import { listMoves, noteMoves } from '../task-moves'
import { getTask, tickDone, updateTask } from '../task-status'

let db: Database.Database
let task: string
beforeEach(() => {
  db = getDatabase(':memory:')
  ensureProjectRow(db, { id: 'p', name: 'Demo', path: '/demo', created_at: 0, updated_at: 0 } as never)
  task = insertTask(db, 'p', { title: 'Lamp', description: '' })
})
afterEach(() => db.close())
const stage = (id = task): string | undefined => getTask(db, id)?.stage
const start = (id: string): void => void db.prepare("INSERT INTO runs (id, task_id, status, started_at) VALUES (?, ?, 'running', 1)").run(id, task)
const end = (id: string, status: string, branch: string | null = null): void => void db.prepare('UPDATE runs SET status = ?, branch_name = ?, completed_at = ? WHERE id = ?').run(status, branch, Date.now() + 1000, id)
const moves = (): string[] => {
  noteMoves(db)
  return listMoves(db, task).reverse().map(({ from, to, cause }) => `${from} > ${to}: ${cause}`)
}

describe('moves', () => {
  it('says what caused each', () => {
    expect(moves()).toEqual([])
    start('r1')
    noteMoves(db)
    end('r1', 'failed')
    noteMoves(db)
    // This one is over before anybody looks
    start('r2')
    end('r2', 'success', 'b')
    noteMoves(db)
    recordRunMerge(db, 'r2', 'abc', Date.now() + 2000)
    expect(moves()).toEqual([
      'Backlog > Running: A run started',
      'Running > Needs you: A run failed',
      'Needs you > Running: A run started',
      'Running > In review: A run passed, and its changes wait for a review',
      'In review > Done: Its changes were merged'
    ])
  })

  it('follows the rules that a person changed', () => {
    setMove(db, 'failed', 'backlog')
    start('r1')
    end('r1', 'failed')
    expect(stage()).toBe('backlog')
    expect(() => setMove(db, 'failed', 'gone')).toThrow('no longer there')
    expect(() => setMove(db, 'nonsense' as never, 'done')).toThrow('not known')
    changeStage(db, 'done', { start: 'default' })
    expect(getBoard(db).stages.at(-1)?.start).toBe('default')
    expect(() => changeStage(db, 'running', { start: 'default' })).toThrow('can’t start another')
  })

  it('keeps a task from Done while something is open', () => {
    const other = insertTask(db, 'p', { title: 'Bulb', description: '' })
    updateTask(db, task, { doneWhen: [{ text: ' It is lit ' }, { text: ' ' }] })
    linkTask(db, task, { taskId: other, kind: 'blocked-by' })
    start('r1')
    end('r1', 'success')
    expect(getTask(db, task)).toMatchObject({ stage: 'needs-you', openChecks: ['“It is lit” is not ticked', 'it waits for “Bulb”'] })
    expect(moves().at(-1)).toBe('Running > Needs you: A run passed, but “It is lit” is not ticked, and it waits for “Bulb”')
    expect(taskAsItem(db, task)?.value).toMatchObject({ doneWhen: [{ text: 'It is lit' }], blockedBy: ['Bulb'] })

    tickDone(db, task, [{ type: 'task', value: { id: 'another', title: 'x', doneWhen: [{ text: 'It is lit', done: true }] } satisfies TaskItem }])
    expect(getTask(db, task)?.openChecks).toHaveLength(2)
    tickDone(db, task, [{ type: 'task', value: { id: task, title: 'x', doneWhen: [{ text: 'It is lit', done: true }] } satisfies TaskItem }])
    expect(() => updateTask(db, task, { stage: 'done' })).toThrow('isn’t done yet: it waits for “Bulb”.')
    updateTask(db, other, { stage: 'done' })
    expect(stage()).toBe('done')
    expect(moves().at(-1)).toBe('Needs you > Done: You changed “Bulb”')
  })

  it('lets a person decide otherwise, and writes that down', () => {
    start('r1')
    end('r1', 'failed')
    db.prepare('UPDATE runs SET completed_at = 2').run()
    expect(() => updateTask(db, task, { stage: 'done' })).toThrow('its last run failed')
    updateTask(db, task, { stage: 'done', anyway: true })
    expect(moves().at(-1)).toBe('Needs you > Done: You moved it, although its last run failed')
  })
})
