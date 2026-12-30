import type Database from 'better-sqlite3'
import { runStage, type BoardField, type BoardSetup, type FieldValue } from '../../../shared/board'
import type { BoardImport, ImportChoices, ImportResult } from '../../../shared/board-import'
import { addField, addStage, changeField, getBoard, orderStages, setFields } from '../board-setup'
import { insertTask } from '../insert-task'
import { linkTask } from '../task-links'
import { noteMoves } from '../task-moves'
import { countOf, type Found, type FoundTask } from './found'
import { readTable } from './table'
import { readTrello } from './trello'
import { asOption, asValue, isDayFirst } from './values'

const PREVIEWED = 50
const DONE = /^(done|closed|resolved|completed?|finished|shipped)$/i
const NEW = /^(backlog|to ?do|open|new|inbox|not started)$/i

const read = (text: string, choices: ImportChoices, board: BoardSetup): Found => {
  const found = /^\s*[{[]/.test(text) ? readTrello(text) : readTable(text, choices, board)
  if (found.tasks.length === 0) throw new Error('There is no task in this file.')
  return found
}

/** Which stage each one of the file becomes. Null makes a new one. */
function stagesFor(found: Found, choices: ImportChoices, board: BoardSetup): Map<string, string | null> {
  return new Map(found.stages.map((name) => {
    const chosen = choices.stages?.[name]
    if (chosen !== undefined && (chosen == null || board.stages.some((s) => s.id === chosen))) return [name, chosen]
    const same = board.stages.find((s) => s.name.toLowerCase() === name.trim().toLowerCase())
    // Only a run puts a task there
    if (same != null) return [name, same.id === runStage(board) ? board.moves.new : same.id]
    return [name, DONE.test(name.trim()) ? board.moves.merged : NEW.test(name.trim()) ? board.moves.new : null]
  }))
}

const knownKeys = (db: Database.Database, source: string): Map<string, string> =>
  new Map((db.prepare('SELECT key, task_id FROM task_imports WHERE source = ?').all(source) as Array<{ key: string; task_id: string }>).map((r) => [r.key, r.task_id]))

const fieldOf = (board: BoardSetup, name: string): BoardField | undefined => board.fields.find((f) => f.name.toLowerCase() === name.trim().toLowerCase())

/** What would happen. Nothing changes yet. */
export function previewTasks(db: Database.Database, file: string, text: string, choices: ImportChoices): BoardImport {
  const board = getBoard(db)
  const found = read(text, choices, board)
  const stages = stagesFor(found, choices, board)
  const known = knownKeys(db, found.source)
  const nameOf = (name: string): string => {
    const id = name === '' ? board.moves.new : stages.get(name)
    return id != null ? (board.stages.find((s) => s.id === id)?.name ?? name) : name
  }
  const dayFirst = new Map(found.fields.map(({ name }) => [name, isDayFirst(found.tasks.flatMap((t) => t.fields[name] ?? []))]))
  const about = (task: FoundTask): string => [
    ...found.fields.flatMap(({ name, kind }) => {
      const value = asValue(kind, task.fields[name] ?? [], dayFirst.get(name) === true)
      return value != null ? [`${name} ${(Array.isArray(value) ? value.join(', ') : String(value)).slice(0, 60)}`] : []
    }),
    ...(task.doneWhen.length > 0 ? [countOf(task.doneWhen.length, 'check')] : []),
    ...(task.comments.length > 0 ? [countOf(task.comments.length, 'comment')] : []),
    ...(task.links.length > 0 ? [countOf(task.links.length, 'link')] : [])
  ].join(' · ')
  return {
    file,
    from: found.from,
    ...(found.columns != null ? { columns: found.columns } : {}),
    stages: found.stages.map((name) => ({ name, count: found.tasks.filter((t) => t.stage === name).length, to: stages.get(name) ?? null })),
    newFields: found.fields.flatMap(({ name }) => (fieldOf(board, name) == null ? [name] : [])),
    tasks: found.tasks.slice(0, PREVIEWED).map((t) => ({ title: t.title, stage: nameOf(t.stage), about: about(t), isKnown: known.has(t.key) })),
    total: found.tasks.length,
    known: found.tasks.filter((t) => known.has(t.key)).length,
    leftOut: found.leftOut
  }
}

/** Adds every task that wasn't imported before, all or none. */
export function importTasks(db: Database.Database, projectId: string, text: string, choices: ImportChoices): ImportResult {
  return db.transaction((): ImportResult => {
    const found = read(text, choices, getBoard(db))
    const tasks = new Map(knownKeys(db, found.source))
    const added = [...new Map(found.tasks.toReversed().map((t) => [t.key, t])).values()].reverse().filter((t) => !tasks.has(t.key))
    const isAdded = new Set(added.map((t) => t.key))
    const problems: string[] = []

    const stages = new Map<string, string>()
    /** A new stage comes after the one before it in the file, and not after Done. */
    let before = getBoard(db).moves.new
    for (const [name, id] of stagesFor(found, choices, getBoard(db))) {
      const same = getBoard(db).stages.find((s) => s.name.toLowerCase() === name.trim().toLowerCase())
      if (id == null && same == null) {
        if (found.from !== 'Trello' && !added.some((t) => t.stage === name)) continue
        const others = getBoard(db).stages.map((s) => s.id)
        const made = addStage(db, name)
        orderStages(db, others.flatMap((other) => (other === before ? [other, made] : [other])))
        stages.set(name, made)
      } else stages.set(name, id ?? same?.id ?? before)
      before = stages.get(name) ?? before
    }
    const values = valuesFor(db, found, added, problems)

    noteMoves(db)
    const place = db.prepare('UPDATE tasks SET placed_stage = ?, placed_at = ?, done_when = ? WHERE id = ?')
    const remember = db.prepare('INSERT INTO task_imports (source, key, task_id) VALUES (?, ?, ?)')
    const now = Date.now()
    // A new task goes on top, so the first of the file is the last to be added
    for (const task of added.toReversed()) {
      const id = insertTask(db, projectId, { title: task.title, description: [task.description, ...(task.comments.length > 0 ? ['Comments', ...task.comments] : [])].filter(Boolean).join('\n\n') })
      tasks.set(task.key, id)
      place.run(stages.get(task.stage) ?? null, stages.has(task.stage) ? now : null, task.doneWhen.length > 0 ? JSON.stringify(task.doneWhen) : null, id)
      setFields(db, id, values.get(task.key) ?? {})
      remember.run(found.source, task.key, id)
    }

    for (const task of found.tasks) {
      const id = tasks.get(task.key)
      for (const { key, kind } of task.links) {
        const other = tasks.get(key)
        // One between two tasks that were here already is the person's now
        if (id == null || other == null || (!isAdded.has(task.key) && !isAdded.has(key))) continue
        try {
          linkTask(db, id, { taskId: other, kind })
        } catch (err) {
          problems.push(`The link from “${task.title}” to ${key}. ${err instanceof Error ? err.message : ''}`)
        }
      }
    }
    noteMoves(db, () => `It was imported from ${found.from}`)
    return { added: added.length, problems }
  })()
}

/** The fields of the tasks to add, by the task's key. The board gets the fields and options it doesn't have. */
function valuesFor(db: Database.Database, found: Found, added: readonly FoundTask[], problems: string[]): Map<string, Record<string, FieldValue | null>> {
  const values = new Map<string, Record<string, FieldValue | null>>(added.map((t) => [t.key, {}]))
  for (const { name, kind: wanted } of found.fields) {
    const given = added.filter((t) => (t.fields[name] ?? []).some((v) => v.trim() !== ''))
    if (given.length === 0) continue
    const known = fieldOf(getBoard(db), name)
    const kind = known?.kind ?? wanted
    const dayFirst = kind === 'date' && isDayFirst(given.flatMap((t) => t.fields[name]))
    const read = given.map((t) => [t, asValue(kind, t.fields[name], dayFirst)] as const)
    const unread = read.filter(([, value]) => value == null)
    if (unread.length > 0) problems.push(`${name} of ${countOf(unread.length, 'task')}, such as “${unread[0][0].fields[name][0]}”: it isn’t a ${kind}.`)

    // The board's own spelling wins, so "bug" is a Bug
    const options = [...(known?.options ?? [])]
    const spelled = (word: string): string => {
      const same = options.find((o) => o.toLowerCase() === word.toLowerCase())
      if (same == null) options.push(asOption(word))
      return same ?? asOption(word)
    }
    const isList = kind === 'choice' || kind === 'labels'
    const final = read.map(([t, value]) => [t.key, !isList || value == null ? value : Array.isArray(value) ? [...new Set(value.map(spelled))] : spelled(String(value))] as const)
    const id = known?.id ?? addField(db, { name, kind, options })
    if (known != null && options.length > known.options.length) changeField(db, id, { options })
    for (const [key, value] of final) values.set(key, { ...values.get(key), [id]: value })
  }
  return values
}
