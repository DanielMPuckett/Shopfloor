import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import type { AttachedItem, AttachItemInput, OpenedItem } from '../../shared/ipc-types'
import { itemProblem, type AttachedFrom, type TaskAttachment, type TaskItem } from '../../shared/item-types'
import type { PortItem } from '../../shared/pipeline-types'
import { fieldValues, getBoard } from './board-setup'
import { blockersOf, getTask } from './task-status'
import { insertTask } from './insert-task'

// ---------------------------------------------------------------------------
// What tools attached to a task on the Board. A task goes through a pipeline
// as an item that carries these along (docs/tools/how-tools-work.md).
// ---------------------------------------------------------------------------

interface AttachmentRow {
  id: string
  task_id: string
  name: string
  type: string
  version: number | null
  from_json: string
}

/** The task as an item for a run's first step, with everything attached to it so far. */
export function taskAsItem(db: Database.Database, taskId: string): PortItem | null {
  const row = db.prepare('SELECT title, description FROM tasks WHERE id = ?').get(taskId) as
    | { title: string; description: string | null }
    | undefined
  if (row == null) return null
  const attachments = db
    .prepare('SELECT id, name, type, version, from_json, value_json FROM task_items WHERE task_id = ? ORDER BY rowid')
    .all(taskId) as Array<AttachmentRow & { value_json: string }>
  const task = getTask(db, taskId)
  const blockedBy = blockersOf(db, taskId)
  const values = fieldValues(db, taskId).get(taskId)
  const fields = getBoard(db).fields.flatMap(({ id, name }) => (values?.[id] != null ? [[name, values[id]] as const] : []))
  const value: TaskItem = {
    id: taskId,
    title: row.title.trim() === '' ? 'Task' : row.title,
    ...(row.description ? { description: row.description } : {}),
    ...(fields.length > 0 ? { fields: Object.fromEntries(fields) } : {}),
    ...(task?.doneWhen != null ? { doneWhen: task.doneWhen } : {}),
    ...(blockedBy.length > 0 ? { blockedBy } : {}),
    ...(attachments.length > 0
      ? {
          attachments: attachments.map((a) => ({
            id: a.id,
            name: a.name,
            item: { type: a.type, value: JSON.parse(a.value_json) as unknown, ...(a.version != null ? { version: a.version } : {}) },
            from: JSON.parse(a.from_json) as AttachedFrom
          }))
        }
      : {})
  }
  return { type: 'task', value }
}

/** Adds items to a task. One with an id that is already there replaces it, so a repeated step doesn't pile them up. */
export function attachToTask(db: Database.Database, taskId: string, attachments: readonly TaskAttachment[]): void {
  const save = db.prepare(
    `INSERT INTO task_items (task_id, id, name, type, version, value_json, from_json) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (task_id, id) DO UPDATE SET name = excluded.name, type = excluded.type, version = excluded.version,
       value_json = excluded.value_json, from_json = excluded.from_json`
  )
  db.transaction(() => {
    for (const { id, name, item, from } of attachments) {
      save.run(taskId, id, name, item.type, item.version ?? null, JSON.stringify(item.value ?? null), JSON.stringify(from))
    }
  })()
}

export function attachmentsOf(items: readonly PortItem[], taskId?: string): TaskAttachment[] {
  return items.flatMap((item) => {
    if (item.type !== 'task' || itemProblem(item) != null) return []
    const task = item.value as TaskItem
    return taskId == null || task.id === taskId ? (task.attachments ?? []) : []
  })
}

/** What the Board shows of a project's attached items, by task. */
export function listAttachedItems(db: Database.Database, projectId: string): Map<string, AttachedItem[]> {
  const rows = db
    .prepare(
      `SELECT i.id, i.task_id, i.name, i.type, i.version, i.from_json FROM task_items i
       JOIN tasks t ON t.id = i.task_id WHERE t.project_id = ? ORDER BY i.rowid`
    )
    .all(projectId) as AttachmentRow[]
  const byTask = new Map<string, AttachedItem[]>()
  for (const { id, task_id: taskId, name, type, from_json: from } of rows) {
    byTask.set(taskId, [...(byTask.get(taskId) ?? []), { id, name, type, from: JSON.parse(from) as AttachedFrom }])
  }
  return byTask
}

/** One attached item with its content, or the task itself when no item is named. */
export function openItem(db: Database.Database, taskId: string, itemId?: string): OpenedItem | null {
  const item = taskAsItem(db, taskId)
  if (item == null) return null
  const { title, attachments = [] } = item.value as TaskItem
  const task = { id: taskId, title }
  if (itemId == null) return { name: title, item, task }
  const found = attachments.find((a) => a.id === itemId)
  return found != null ? { name: found.name, item: found.item, from: found.from, task } : null
}

/** Attaches an item that a person sent, to the task they chose or to a new one. */
export function attachSentItem(db: Database.Database, { projectId, toTaskId, what }: AttachItemInput): { taskId: string; itemId: string } {
  const sent = 'itemId' in what ? openItem(db, what.taskId, what.itemId) : what
  if (sent?.from == null) throw new Error('This item is no longer there.')
  const { name, item, from } = sent
  const problem = itemProblem(item)
  if (problem != null) throw new Error(`"${name}" can't be sent: ${problem}`)
  if (toTaskId != null && db.prepare('SELECT 1 FROM tasks WHERE id = ? AND project_id = ?').get(toTaskId, projectId) == null) {
    throw new Error('This task is no longer there.')
  }
  return db.transaction(() => {
    const taskId = toTaskId ?? insertTask(db, projectId, { title: name, description: '' })
    // The same item sent twice stays one
    const itemId = 'itemId' in what ? what.itemId : randomUUID()
    attachToTask(db, taskId, [{ id: itemId, name, item, from }])
    return { taskId, itemId }
  })()
}
