import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { getDatabase } from '../db/database'
import { ensureProjectRow } from '../db/project-row'
import { listTasks } from '../tasks/task-status'

// A project's file as version 21 left it, with cards and tasks apart.
let dir: string
let old: Database.Database
let db: Database.Database | null = null

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shopfloor-cards-'))
  old = getDatabase(join(dir, 'state.db'))
  old.exec(`ALTER TABLE tasks DROP COLUMN placed_stage; ALTER TABLE tasks DROP COLUMN placed_at;
    ALTER TABLE rewrite_skill_proposals DROP COLUMN run_id;
    ALTER TABLE rewrite_skill_proposals DROP COLUMN retry;
    ALTER TABLE wave_steps DROP COLUMN result_json; ALTER TABLE wave_steps DROP COLUMN items_json; ALTER TABLE wave_steps DROP COLUMN tool_uses_json; DROP TABLE task_items;
    DROP TABLE task_imports; DROP TABLE task_moves; ALTER TABLE tasks DROP COLUMN done_when; ALTER TABLE tasks DROP COLUMN seen_stage; ALTER TABLE tasks DROP COLUMN seen_event;
    DROP TABLE task_links; ALTER TABLE tasks DROP COLUMN sprint_id; ALTER TABLE tasks DROP COLUMN position; DROP TABLE sprints;
    DROP TABLE task_fields; DROP TABLE board_fields; DROP TABLE board_moves; DROP TABLE board_stages;
    DELETE FROM schema_migrations WHERE version >= 22`)
})
afterEach(() => {
  db?.close()
  db = null
  rmSync(dir, { recursive: true })
})

const migrate = (): Database.Database => {
  old.close()
  db?.close()
  return (db = getDatabase(join(dir, 'state.db')))
}
const addCard = (id: string, status: string, more: { description?: string; source?: string; criteria?: string; completed?: number } = {}): void => {
  old
    .prepare('INSERT INTO quests (id, project_id, title, description, source, criteria, status, created_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, 10, ?)')
    .run(id, 'p', `Card ${id}`, more.description ?? null, more.source ?? null, more.criteria ?? null, status, more.completed ?? null)
}

it('turns every card into a task, and keeps the tasks', () => {
  old.exec(`INSERT INTO projects VALUES ('p', 'Demo', '/demo', 0, 0);
    INSERT INTO tasks (id, project_id, title, description, created_at, updated_at, source_issue_number) VALUES ('t', 'p', 'Task', 'Text', 5, 6, 7);
    INSERT INTO tasks (id, project_id, title, created_at, updated_at) VALUES ('t2', 'p', 'Other', 4, 4);
    INSERT INTO runs (id, task_id, status, completed_at) VALUES ('r', 't', 'failed', 8), ('r1', 't', 'success', 9), ('r2', 't2', 'success', 9)`)
  addCard('a', 'backlog', { description: 'Why' })
  addCard('b', 'active', { description: 'What', criteria: 'It works', source: 'https://example.com/1' })
  addCard('c', 'cleared', { completed: 30 })
  old.exec("INSERT INTO quest_runs VALUES ('b', 'r'), ('b', 'r1'), ('b', 'r2')")
  const cards = old.prepare('SELECT * FROM quests ORDER BY id').all()

  const tasks = listTasks(migrate(), 'p')
  expect(tasks).toHaveLength(5)
  const byId = Object.fromEntries(tasks.map((t) => [t.id, t]))
  expect(byId.t).toMatchObject({ title: 'Task', description: 'Text', status: 'done', stage: 'done', createdAt: 5, sourceIssueNumber: 7 })
  expect(byId.a).toMatchObject({ title: 'Card a', description: 'Why', stage: 'backlog', started: false, createdAt: 10, updatedAt: 10 })
  expect(byId.b).toMatchObject({ title: 'Card b', stage: 'needs-you' })
  expect(byId.b.description).toMatch(/^What\n\nFinished when: It works\n\nSource: https:\/\/example.com\/1\n\nLinked tasks: (Task; Other|Other; Task)$/)
  expect(byId.c).toMatchObject({ description: '', stage: 'done', updatedAt: 30 })
  // The way back
  expect(db?.prepare('SELECT * FROM quests ORDER BY id').all()).toEqual(cards)
  expect(db?.prepare('SELECT COUNT(*) AS n FROM quest_runs').get()).toEqual({ n: 3 })
})

it('happens once', () => {
  addCard('a', 'backlog')
  migrate().close()
  db = getDatabase(join(dir, 'state.db'))
  expect(listTasks(db, 'p')).toHaveLength(1)
})

it('works for a project that had cards and no task yet', () => {
  addCard('a', 'backlog')
  const project = { id: 'p', name: 'Demo', path: '/demo' }
  ensureProjectRow(migrate(), project)
  expect(db?.prepare('SELECT id, name, path FROM projects').all()).toEqual([project])
  expect(listTasks(migrate(), 'p')).toHaveLength(1)
})

it('works when the project had another id before, too', () => {
  old.exec(`INSERT INTO projects VALUES ('before', 'Demo', '/demo', 0, 0);
    INSERT INTO tasks (id, project_id, title, created_at, updated_at) VALUES ('t', 'before', 'Task', 5, 6)`)
  addCard('a', 'backlog')
  ensureProjectRow(migrate(), { id: 'p', name: 'Demo', path: '/demo' })
  expect(db?.prepare('SELECT id, path FROM projects').all()).toEqual([{ id: 'p', path: '/demo' }])
  expect(listTasks(migrate(), 'p').map((t) => t.id).sort()).toEqual(['a', 't'])
})
