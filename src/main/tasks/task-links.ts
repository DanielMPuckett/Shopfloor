import type Database from 'better-sqlite3'
import { TYPE_FIELD, type LinkKind, type TaskLink } from '../../shared/board'
import { getBoard, setFields } from './board-setup'
import { insertTask } from './insert-task'
import { getTask } from './task-status'

type Kind = 'blocks' | 'relates' | 'bug'
interface Row { from_task: string; to_task: string; kind: Kind }

/** The connections of every task, each as that task sees it. */
export function listLinks(db: Database.Database): Map<string, TaskLink[]> {
  const byTask = new Map<string, TaskLink[]>()
  const add = (id: string, taskId: string, kind: LinkKind): void => void byTask.set(id, [...(byTask.get(id) ?? []), { taskId, kind }])
  for (const { from_task: from, to_task: to, kind } of db.prepare('SELECT * FROM task_links ORDER BY rowid').all() as Row[]) {
    add(from, to, kind)
    add(to, from, kind === 'blocks' ? 'blocked-by' : kind === 'bug' ? 'bug-of' : kind)
  }
  return byTask
}

const asRow = (taskId: string, { taskId: other, kind }: TaskLink): [string, string, Kind] =>
  kind === 'blocked-by' ? [other, taskId, 'blocks'] : kind === 'bug-of' ? [other, taskId, 'bug'] : [taskId, other, kind]

export function linkTask(db: Database.Database, taskId: string, link: TaskLink): void {
  const [from, to, kind] = asRow(taskId, link)
  if (from === to) throw new Error('A task can’t be linked to itself.')
  const isThere = db.prepare('SELECT 1 FROM tasks WHERE id = ?')
  if (isThere.get(from) == null || isThere.get(to) == null) throw new Error('This task is no longer there.')
  if (kind === 'blocks' && isWaitingFor(db, from, to)) throw new Error('The other task waits for this one already, so neither could start.')
  // Seen from the other side, it is the same one
  if (kind === 'relates' && db.prepare("SELECT 1 FROM task_links WHERE from_task = ? AND to_task = ? AND kind = 'relates'").get(to, from) != null) return
  db.prepare('INSERT OR IGNORE INTO task_links (from_task, to_task, kind) VALUES (?, ?, ?)').run(from, to, kind)
}

/** Whether a task waits for another one, also through tasks in between. */
function isWaitingFor(db: Database.Database, taskId: string, other: string): boolean {
  return db.prepare(`
    WITH RECURSIVE before (id) AS (
      SELECT from_task FROM task_links WHERE to_task = ? AND kind = 'blocks'
      UNION SELECT l.from_task FROM task_links l JOIN before ON l.to_task = before.id AND l.kind = 'blocks'
    ) SELECT 1 FROM before WHERE id = ?`).get(taskId, other) != null
}

export function unlinkTask(db: Database.Database, taskId: string, link: TaskLink): void {
  const [from, to, kind] = asRow(taskId, link)
  db.prepare('DELETE FROM task_links WHERE kind = @kind AND ((from_task = @from AND to_task = @to) OR (@kind = \'relates\' AND from_task = @to AND to_task = @from))').run({ from, to, kind })
}

export function reportBug(db: Database.Database, taskId: string, title: string): string {
  const task = getTask(db, taskId)
  if (task == null) throw new Error('This task is no longer there.')
  if (title.trim() === '') throw new Error('A bug needs a title.')
  return db.transaction(() => {
    const bug = insertTask(db, task.projectId, { title: title.trim(), description: '' })
    // A person can rename the types
    const type = getBoard(db).fields.find((f) => f.id === TYPE_FIELD)?.options.find((o) => o.toLowerCase() === 'bug')
    if (type != null) setFields(db, bug, { [TYPE_FIELD]: type })
    linkTask(db, taskId, { taskId: bug, kind: 'bug' })
    return bug
  })()
}
