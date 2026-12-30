import type Database from 'better-sqlite3'
import { readFileSync } from 'fs'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Task } from '../../../../shared/ipc-types'
import { getDatabase } from '../../../db/database'
import { ensureProjectRow } from '../../../db/project-row'
import { getBoard } from '../../board-setup'
import { listMoves } from '../../task-moves'
import { deleteTask, listTasks, updateTask } from '../../task-status'
import { importTasks, previewTasks } from '../import-tasks'
import { readDay, readNumber } from '../values'

let db: Database.Database
beforeEach(() => {
  db = getDatabase(':memory:')
  ensureProjectRow(db, { id: 'p', name: 'Demo', path: '/demo', created_at: 0, updated_at: 0 } as never)
})
afterEach(() => db.close())
const tasks = (): Task[] => listTasks(db, 'p').sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
const named = (title: string): Task => {
  const task = tasks().find((t) => t.title === title)
  if (task == null) throw new Error(`No ${title}`)
  return task
}
const stageOf = (title: string): string | undefined => getBoard(db).stages.find((s) => s.id === named(title).stage)?.name
/** By the name of the field. */
const fields = (title: string): Record<string, unknown> => Object.fromEntries(getBoard(db).fields.flatMap(({ id, name }) => (named(title).fields?.[id] != null ? [[name, named(title).fields?.[id]]] : [])))

describe('a board from Trello', () => {
  const text = readFileSync(join(__dirname, 'trello-board.json'), 'utf8')

  it('shows first what will happen', () => {
    expect(previewTasks(db, 'shop.json', text, {})).toEqual({
      file: 'shop.json', from: 'Trello', total: 4, known: 0,
      stages: [{ name: 'To Do', count: 2, to: 'backlog' }, { name: 'Doing', count: 1, to: null }, { name: 'Done', count: 1, to: 'done' }],
      newFields: ['Labels', 'Due', 'People', 'Priority', 'Hours'],
      tasks: [
        { title: 'Measure', stage: 'Backlog', about: '', isKnown: false },
        { title: 'Buy screws', stage: 'Backlog', about: '', isKnown: false },
        { title: 'Build the shelf', stage: 'Doing', about: 'Labels Wood, red · Due 2026-12-31 · People Ada Example · Priority High · Hours 2.5 · 3 checks · 2 comments', isKnown: false },
        { title: 'Sweep', stage: 'Done', about: '', isKnown: false }
      ],
      leftOut: ['2 cards that are archived', '1 attached file. The addresses go into the descriptions']
    })
    expect(tasks()).toEqual([])
    expect(getBoard(db).stages).toHaveLength(5)
  })

  it('comes with its lists, cards, checklists, labels and comments', () => {
    expect(importTasks(db, 'p', text, {})).toEqual({ added: 4, problems: [] })
    expect(tasks().map((t) => t.title)).toEqual(['Measure', 'Buy screws', 'Build the shelf', 'Sweep'])
    expect(['Measure', 'Build the shelf', 'Sweep'].map(stageOf)).toEqual(['Backlog', 'Doing', 'Done'])
    expect(fields('Build the shelf')).toEqual({ Labels: ['Wood', 'red'], Due: '2026-12-31', People: ['Ada Example'], Priority: 'High', Hours: 2.5 })
    expect(named('Build the shelf').doneWhen).toEqual([{ text: 'Safety: Glasses', done: true }, { text: 'Safety: Gloves' }, { text: 'Tools: Drill' }])
    expect(named('Build the shelf').description).toBe('For the **hall**.\n\nAttachments\n\nplan.pdf: https://trello.com/1/cards/c1/attachments/a1/download/plan.pdf\n\nComments\n\nBo Example, 2026-12-01: Oak or pine?\n\nAda Example, 2026-12-03: Oak then.')
    expect(listMoves(db, named('Sweep').id)).toMatchObject([{ to: 'Done', cause: 'It was imported from Trello' }])
  })

  it('adds nothing twice, and leaves what a person changed', () => {
    importTasks(db, 'p', text, {})
    updateTask(db, named('Measure').id, { title: 'Measure twice' })
    deleteTask(db, '/nowhere', named('Buy screws').id)
    const newer = JSON.parse(text) as { cards: Array<Record<string, unknown>> }
    newer.cards.push({ id: 'c9', name: 'Paint', idList: 'l1', pos: 99 })
    expect(previewTasks(db, 'shop.json', JSON.stringify(newer), {})).toMatchObject({ total: 5, known: 3 })
    // The deleted one is new again
    expect(importTasks(db, 'p', JSON.stringify(newer), {}).added).toBe(2)
    expect(tasks().map((t) => t.title).sort()).toEqual(['Build the shelf', 'Buy screws', 'Measure twice', 'Paint', 'Sweep'])
    expect(getBoard(db).stages.map((s) => s.name)).toEqual(['Backlog', 'Doing', 'Running', 'Needs you', 'In review', 'Done'])
  })

  it('puts a list in the stage that a person chose', () => {
    importTasks(db, 'p', text, { stages: { Doing: 'needs-you', 'To Do': null } })
    expect(['Measure', 'Build the shelf'].map(stageOf)).toEqual(['To Do', 'Needs you'])
  })

  it('says when a file is something else', () => {
    for (const other of ['{"name":1}', '{not json', '[]']) expect(() => previewTasks(db, 'x', other, {})).toThrow('not a board from Trello')
    expect(() => previewTasks(db, 'x', '{"lists":[],"cards":[]}', {})).toThrow('no task in this file')
  })
})

describe('a table', () => {
  const text = 'Task;Notes;Status;Kind;Tags;Due;Size;Who\nFix door;"It creaks\nand sticks";Doing;bug;wood, metal;31.12.2026;1,5;Ada\nFix door;;Running;;;soon;;\n;no title;;;;;;\n'

  it('guesses the columns, and follows the person', () => {
    const first = previewTasks(db, 'jobs.csv', text, {})
    expect(first.columns).toEqual([
      { name: 'Task', example: 'Fix door', target: 'title' },
      { name: 'Notes', example: 'It creaks\nand sticks', target: 'description' },
      { name: 'Status', example: 'Doing', target: 'stage' },
      { name: 'Kind', example: 'bug', target: 'skip' },
      { name: 'Tags', example: 'wood, metal', target: 'new:labels' },
      { name: 'Due', example: '31.12.2026', target: 'new:date' },
      { name: 'Size', example: '1,5', target: 'skip' },
      { name: 'Who', example: 'Ada', target: 'skip' }
    ])
    expect(first.leftOut).toEqual(['The columns Kind, Size, Who', '1 row without a title'])
    // A run alone puts a task in Running
    expect(first.stages).toEqual([{ name: 'Doing', count: 1, to: null }, { name: 'Running', count: 1, to: 'backlog' }])

    const choices = { columns: { Kind: 'field:type', Size: 'new:number' } as const, stages: { Doing: 'in-review' } }
    expect(previewTasks(db, 'jobs.csv', text, choices).leftOut).toEqual(['The column Who', '1 row without a title'])
    expect(importTasks(db, 'p', text, choices)).toEqual({ added: 2, problems: ['Due of 1 task, such as “soon”: it isn’t a date.'] })
    expect(tasks()[0]).toMatchObject({ title: 'Fix door', description: 'It creaks\nand sticks', stage: 'in-review' })
    expect(fields('Fix door')).toEqual({ Type: 'Bug', Tags: ['wood', 'metal'], Due: '2026-12-31', Size: 1.5 })
    expect(importTasks(db, 'p', text, choices).added).toBe(0)
  })

  it('reads what is in quotes, ticks, and a number of its own', () => {
    const csv = '\ufeffID,Name,Checklist,Type\n7,"Say ""hi""","[x] Loud\n[ ] Clear",Epic\n8,Wave,,feature\n'
    importTasks(db, 'p', csv, {})
    expect(named('Say "hi"').doneWhen).toEqual([{ text: 'Loud', done: true }, { text: 'Clear' }])
    expect([fields('Say "hi"'), fields('Wave')]).toEqual([{ Type: 'Epic' }, { Type: 'Feature' }])
    expect(getBoard(db).fields[0].options).toEqual(['Feature', 'Bug', 'Chore', 'Epic'])
    // Its text changed there, but it is still number 7
    expect(importTasks(db, 'p', csv.replace('hi', 'hello'), {}).added).toBe(0)
  })

  it('says what is wrong with a file', () => {
    expect(() => previewTasks(db, 'x', 'Title\n', {})).toThrow('no rows')
    expect(() => previewTasks(db, 'x', '', {})).toThrow('no rows')
  })
})

describe('words of other programs', () => {
  it('are read as days and numbers', () => {
    expect(['2026-12-31T10:00Z', '2026/1/2', '12/Jan/26 3:04 PM', 'Jan 5, 2026', '5 January 2026', '12/31/2026', '02/03/2026', '31/12/2026', '2026-02-31', 'x'].map((t) => readDay(t)))
      .toEqual(['2026-12-31', '2026-01-02', '2026-01-12', '2026-01-05', '2026-01-05', '2026-12-31', '2026-02-03', null, null, null])
    expect(readDay('02/03/2026', true)).toBe('2026-03-02')
    expect(['1.5', '1,5', '1,234.5', '1.234,5', '-3', '5 h', ''].map(readNumber)).toEqual([1.5, 1.5, 1234.5, 1234.5, -3, null, null])
  })
})

describe('an export from Jira', () => {
  const unixText = readFileSync(join(__dirname, 'jira.csv'), 'utf8').replace(/\r\n/g, '\n')

  it.each([['Linux', '\n'], ['Windows', '\r\n']])('comes with types, statuses, fields, links and comments, in a file from %s', (_system, lineEnd) => {
    const text = unixText.replaceAll('\n', lineEnd)
    const first = previewTasks(db, 'Jira.csv', text, {})
    expect(first).toMatchObject({
      from: 'Jira', total: 3,
      stages: [{ name: 'In Progress', to: null }, { name: 'Done', to: 'done' }, { name: 'To Do', to: 'backlog' }],
      newFields: ['Priority', 'Assignee', 'Reporter', 'Due date', 'Labels', 'Story point estimate', 'Team', 'Start date', 'Sprint']
    })
    expect(first.leftOut).toEqual([
      'The columns Issue id, Project key, Project name, Resolution, Assignee Id, Created, Votes, Watchers, Attachment, Custom field (Rank), Parent summary, Status Category',
      'What kind of link it is, for Cloners. They become “Relates to”',
      '1 link to tasks that are not in the file, such as SHOP-9'
    ])

    expect(importTasks(db, 'p', text, {})).toEqual({ added: 3, problems: [] })
    expect(tasks().map((t) => [t.title, stageOf(t.title)])).toEqual([['Sign in with a key', 'In Progress'], ['Keys can be stored', 'Done'], ['Accounts', 'Backlog']])
    expect(fields('Sign in with a key')).toEqual({
      'Type': 'Story', 'Priority': 'High', 'Assignee': 'Ada Example', 'Reporter': 'Bo Example', 'Due date': '2027-01-15', 'Labels': ['security', 'login'],
      'Story point estimate': 5, 'Team': 'Blue', 'Start date': '2026-12-02', 'Sprint': ['Sprint 1', 'Sprint 2']
    })
    expect(fields('Keys can be stored')).toMatchObject({ Type: 'Bug' })
    expect(named('Sign in with a key').description).toBe('As a user,\nI want *no password*.\n\nComments\n\n2026-12-02: Which keys?\nAny?\n\n2026-12-03: FIDO2; the usual ones.')
    // Each link is in the file twice, once from each side
    expect(named('Sign in with a key').links).toEqual(expect.arrayContaining([{ taskId: named('Keys can be stored').id, kind: 'blocked-by' }, { taskId: named('Accounts').id, kind: 'relates' }]))
    expect(named('Sign in with a key').links).toHaveLength(2)
    expect(importTasks(db, 'p', text, {}).added).toBe(0)
  })

  it('leaves out a link that would make two tasks wait for each other', () => {
    const { problems, added } = importTasks(db, 'p', 'Summary,Issue key,Inward issue link (Blocks)\nA,X-1,X-2\nB,X-2,X-1\n', {})
    expect(added).toBe(2)
    expect(problems).toEqual(['The link from “B” to X-1. The other task waits for this one already, so neither could start.'])
  })

  it('follows a new link to a task that was here before', () => {
    importTasks(db, 'p', 'Summary,Issue key\nA,X-1\n', {})
    importTasks(db, 'p', 'Summary,Issue key,Outward issue link (Blocks)\nA,X-1,\nB,X-2,X-1\n', {})
    expect(named('A').links).toEqual([{ taskId: named('B').id, kind: 'blocked-by' }])
  })
})
