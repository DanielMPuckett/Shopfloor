import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import { listSprints } from './sprints'
import { runStage, TYPE_FIELD, valueProblem, type BoardEvent, type BoardField, type BoardSetup, type FieldValue } from '../../shared/board'

export function getBoard(db: Database.Database): BoardSetup {
  const moves = db.prepare('SELECT event, stage_id FROM board_moves').all() as Array<{ event: BoardEvent; stage_id: string }>
  const fields = db.prepare('SELECT id, name, kind, options_json FROM board_fields ORDER BY position').all() as Array<Omit<BoardField, 'options'> & { options_json: string }>
  return {
    stages: db.prepare('SELECT id, name, task_limit AS "limit", start_pipeline AS start FROM board_stages ORDER BY position').all() as BoardSetup['stages'],
    fields: fields.map(({ options_json: options, ...field }) => ({ ...field, options: JSON.parse(options) as string[] })),
    moves: Object.fromEntries(moves.map(({ event, stage_id: stage }) => [event, stage])) as BoardSetup['moves'],
    sprints: listSprints(db)
  }
}

/** A name without spaces around it, which no other one has. */
function nameFor(what: 'stage' | 'field', name: string, others: ReadonlyArray<{ name: string }>): string {
  const clean = name.trim()
  if (clean === '') throw new Error(`A ${what} needs a name.`)
  if (others.some((o) => o.name.toLowerCase() === clean.toLowerCase())) throw new Error(`There is a ${what} called "${clean}" already.`)
  return clean
}
function find<T extends { id: string }>(list: readonly T[], id: string, what: string): T {
  const found = list.find((one) => one.id === id)
  if (found == null) throw new Error(`This ${what} is no longer there.`)
  return found
}
const LAST = { board_stages: 'SELECT COALESCE(MAX(position), 0) + 1 AS n FROM board_stages', board_fields: 'SELECT COALESCE(MAX(position), 0) + 1 AS n FROM board_fields' }
const next = (db: Database.Database, table: keyof typeof LAST): number => (db.prepare(LAST[table]).get() as { n: number }).n

function order(db: Database.Database, table: keyof typeof LAST, now: ReadonlyArray<{ id: string }>, ids: readonly string[]): void {
  if (ids.length !== now.length || now.some(({ id }) => !ids.includes(id))) throw new Error('The board was changed in the meantime. Please try again.')
  const move = db.prepare(`UPDATE ${table} SET position = ? WHERE id = ?`)
  db.transaction(() => ids.forEach((id, i) => move.run(i + 1, id)))()
}

// ---- Stages ----

export function addStage(db: Database.Database, name: string): string {
  const id = randomUUID()
  db.prepare('INSERT INTO board_stages (id, name, position) VALUES (?, ?, ?)').run(id, nameFor('stage', name, getBoard(db).stages), next(db, 'board_stages'))
  return id
}

export function changeStage(db: Database.Database, id: string, { name, limit, start }: { name?: string; limit?: number | null; start?: string | null }): void {
  const { stages } = getBoard(db)
  const stage = find(stages, id, 'stage')
  if (start != null && id === runStage(getBoard(db))) throw new Error('Tasks are in this stage because a run started, so it can’t start another.')
  if (limit != null && (!Number.isInteger(limit) || limit < 1)) throw new Error('A limit has to be a whole number, such as 3.')
  db.prepare('UPDATE board_stages SET name = ?, task_limit = ?, start_pipeline = ? WHERE id = ?').run(
    name != null ? nameFor('stage', name, stages.filter((s) => s.id !== id)) : stage.name, limit === undefined ? stage.limit : limit, start === undefined ? stage.start : start, id
  )
}

export function setMove(db: Database.Database, event: BoardEvent, stage: string): void {
  find(getBoard(db).stages, stage, 'stage')
  if (db.prepare('UPDATE board_moves SET stage_id = ? WHERE event = ?').run(stage, event).changes === 0) throw new Error('This rule is not known.')
}

export const orderStages = (db: Database.Database, ids: readonly string[]): void => order(db, 'board_stages', getBoard(db).stages, ids)

export function removeStage(db: Database.Database, id: string, to: string): void {
  const { stages } = getBoard(db)
  find(stages, id, 'stage')
  if (id === to) throw new Error('Choose another stage for its tasks.')
  find(stages, to, 'stage')
  db.transaction(() => {
    db.prepare('UPDATE tasks SET placed_stage = ? WHERE placed_stage = ?').run(to, id)
    db.prepare('UPDATE board_moves SET stage_id = ? WHERE stage_id = ?').run(to, id)
    db.prepare('DELETE FROM board_stages WHERE id = ?').run(id)
  })()
}

// ---- Fields ----

const cleanOptions = (options: readonly string[]): string[] => [...new Set(options.map((o) => o.trim()).filter(Boolean))]

export function addField(db: Database.Database, { name, kind, options }: Omit<BoardField, 'id'>): string {
  const id = randomUUID()
  db.prepare('INSERT INTO board_fields (id, name, kind, options_json, position) VALUES (?, ?, ?, ?, ?)').run(
    id, nameFor('field', name, getBoard(db).fields), kind, JSON.stringify(cleanOptions(options)), next(db, 'board_fields')
  )
  return id
}

export function changeField(db: Database.Database, id: string, { name, options }: { name?: string; options?: string[] }): void {
  const { fields } = getBoard(db)
  const field = find(fields, id, 'field')
  const left = options != null ? cleanOptions(options) : field.options
  db.transaction(() => {
    db.prepare('UPDATE board_fields SET name = ?, options_json = ? WHERE id = ?').run(
      name != null ? nameFor('field', name, fields.filter((f) => f.id !== id)) : field.name, JSON.stringify(left), id
    )
    if (field.kind !== 'choice' && field.kind !== 'labels') return
    for (const { task_id: taskId, value_json: json } of db.prepare('SELECT task_id, value_json FROM task_fields WHERE field_id = ?').all(id) as Array<{ task_id: string; value_json: string }>) {
      const value = JSON.parse(json) as string | string[]
      const kept = Array.isArray(value) ? value.filter((v) => left.includes(v)) : left.includes(value) ? value : null
      saveValue(db, taskId, id, kept)
    }
  })()
}

export const orderFields = (db: Database.Database, ids: readonly string[]): void => order(db, 'board_fields', getBoard(db).fields, ids)

export function removeField(db: Database.Database, id: string): void {
  if (id === TYPE_FIELD) throw new Error('Every task can have a type, so this field stays.')
  // Its values go with it
  db.prepare('DELETE FROM board_fields WHERE id = ?').run(id)
}

/** With nothing in it, the task has no value for the field. */
function saveValue(db: Database.Database, taskId: string, fieldId: string, value: FieldValue | null): void {
  if (value == null || value.toString() === '') db.prepare('DELETE FROM task_fields WHERE task_id = ? AND field_id = ?').run(taskId, fieldId)
  else {
    db.prepare('INSERT INTO task_fields (task_id, field_id, value_json) VALUES (?, ?, ?) ON CONFLICT (task_id, field_id) DO UPDATE SET value_json = excluded.value_json').run(
      taskId, fieldId, JSON.stringify(value)
    )
  }
}

/** Changes the values that are named, and leaves the others. */
export function setFields(db: Database.Database, taskId: string, values: Record<string, FieldValue | null>): void {
  const { fields } = getBoard(db)
  for (const [id, value] of Object.entries(values)) {
    const field = find(fields, id, 'field')
    const problem = value == null || value === '' ? null : valueProblem(field, value)
    if (problem != null) throw new Error(problem)
    saveValue(db, taskId, id, value)
  }
}

/** The values of a project's tasks, or of one, by task and then by field. */
export function fieldValues(db: Database.Database, taskId?: string): Map<string, Record<string, FieldValue>> {
  const rows = db.prepare('SELECT task_id, field_id, value_json FROM task_fields WHERE ? IS NULL OR task_id = ?').all(taskId ?? null, taskId ?? null) as Array<{ task_id: string; field_id: string; value_json: string }>
  const byTask = new Map<string, Record<string, FieldValue>>()
  for (const { task_id: id, field_id: fieldId, value_json: json } of rows) {
    byTask.set(id, { ...byTask.get(id), [fieldId]: JSON.parse(json) as FieldValue })
  }
  return byTask
}
