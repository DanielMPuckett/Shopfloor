import type Database from 'better-sqlite3'
import { rmSync } from 'fs'
import { join } from 'path'
import { listAttachedItems } from './task-items'
import { listLinks } from './task-links'
import { runStage, type BoardEvent, type BoardSetup } from '../../shared/board'
import { fieldValues, getBoard, setFields } from './board-setup'
import type { Task, TaskChanges } from '../../shared/ipc-types'

interface TaskRow {
  id: string
  project_id: string
  title: string
  description: string | null
  status: string
  event: BoardEvent
  placed_stage: string | null
  started: number
  no_changes: number
  created_at: number
  position: number | null
  sprint_id: string | null
  updated_at: number
  source_issue_number: number | null
  source_issue_url: string | null
}

// A task's status is read from its latest run instead of being stored, so it
// can't fall behind when a run ends in a crash. `runs` has no creation time;
// rowid is its insertion order. `tasks.status` is no longer read.
//
// The stage on the board comes from the same run: `event` is the last thing that
// happened to it, and the board says where that leads. A person can put a task
// elsewhere, which holds until its run ends or is merged after that, or a new
// one starts.
const SELECT_TASKS = `
  SELECT t.id, t.project_id, t.title, t.description, t.created_at, t.source_issue_number, t.source_issue_url, t.position, t.sprint_id,
    MAX(t.updated_at, COALESCE(r.started_at, 0), COALESCE(r.completed_at, 0)) AS updated_at,
    CASE
      WHEN r.id IS NULL THEN 'waiting'
      WHEN r.status = 'success' THEN 'done'
      WHEN r.status = 'failed' THEN CASE WHEN r.stopped = 1 THEN 'stopped' ELSE 'failed' END
      WHEN EXISTS (SELECT 1 FROM run_pauses p WHERE p.run_id = r.id AND p.resolved_at IS NULL) THEN 'needs-you'
      WHEN r.status = 'running' THEN 'running'
      ELSE 'waiting'
    END AS status,
    r.id IS NOT NULL AS started,
    COALESCE(r.status = 'success' AND r.no_changes = 1, 0) AS no_changes,
    CASE
      WHEN r.id IS NULL THEN 'new'
      WHEN r.status NOT IN ('success', 'failed') THEN
        CASE WHEN EXISTS (SELECT 1 FROM run_pauses p WHERE p.run_id = r.id AND p.resolved_at IS NULL)
          THEN 'asks' ELSE 'started' END
      WHEN m.run_id IS NOT NULL THEN 'merged'
      WHEN r.stopped = 1 THEN 'stopped'
      WHEN r.status = 'failed' THEN 'failed'
      WHEN r.no_changes = 1 THEN 'unchanged'
      WHEN r.branch_name IS NOT NULL THEN 'review'
      ELSE 'passed'
    END AS event,
    CASE WHEN r.id IS NULL OR (r.status IN ('success', 'failed') AND t.placed_at >= MAX(COALESCE(r.completed_at, 0), COALESCE(m.merged_at, 0)))
      THEN t.placed_stage END AS placed_stage
  FROM tasks t
  LEFT JOIN runs r ON r.rowid = (SELECT MAX(latest.rowid) FROM runs latest WHERE latest.task_id = t.id)
  LEFT JOIN run_merges m ON m.run_id = r.id`

function rowToTask(row: TaskRow, { stages, moves }: BoardSetup, fields: Map<string, Task['fields']>): Task {
  const placed = stages.find((s) => s.id === row.placed_stage)
  const values = fields.get(row.id)
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description ?? '',
    status: row.status as Task['status'],
    stage: placed?.id ?? moves[row.event],
    started: row.started === 1,
    noChanges: row.no_changes === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sourceIssueNumber: row.source_issue_number,
    sourceIssueUrl: row.source_issue_url,
    position: row.position ?? 0,
    ...(row.sprint_id != null ? { sprintId: row.sprint_id } : {}),
    ...(values != null ? { fields: values } : {})
  }
}

/** A project's tasks, newest first. Leaves out those that Shopfloor made itself, such as for an evaluation. */
export function listTasks(db: Database.Database, projectId: string): Task[] {
  const rows = db
    .prepare(`${SELECT_TASKS} WHERE t.project_id = ? AND t.is_evaluation = 0 ORDER BY t.created_at DESC`)
    .all(projectId) as TaskRow[]
  const items = listAttachedItems(db, projectId)
  const board = getBoard(db)
  const fields = fieldValues(db, { projectId })
  const links = listLinks(db)
  return rows.map((row) => {
    const attached = items.get(row.id)
    const linked = links.get(row.id)
    return { ...rowToTask(row, board, fields), ...(linked != null ? { links: linked } : {}), ...(attached != null ? { items: attached } : {}) }
  })
}

export function getTask(db: Database.Database, taskId: string): Task | null {
  const row = db.prepare(`${SELECT_TASKS} WHERE t.id = ?`).get(taskId) as TaskRow | undefined
  return row != null ? rowToTask(row, getBoard(db), fieldValues(db, { taskId })) : null
}

/** Changes a task's text or fields, or puts it in another stage. */
export function updateTask(db: Database.Database, taskId: string, { title, description, stage, fields }: TaskChanges): Task {
  const task = getTask(db, taskId)
  if (task == null) throw new Error('This task is no longer there.')
  if (title?.trim() === '') throw new Error('A task needs a title.')
  const now = Date.now()
  if (stage != null && stage !== task.stage) {
    const board = getBoard(db)
    if (!board.stages.some((s) => s.id === stage)) throw new Error('This stage is no longer there.')
    if (stage === runStage(board)) throw new Error('Only a run puts a task there. Start one instead.')
    if (task.started && ['waiting', 'running', 'needs-you'].includes(task.status)) {
      throw new Error(`"${task.title}" has a run going. Stop the run before you move it.`)
    }
  }
  db.transaction(() => {
    db.prepare('UPDATE tasks SET title = ?, description = ?, updated_at = ? WHERE id = ?').run(
      title?.trim() ?? task.title, description ?? task.description, now, taskId
    )
    if (fields != null) setFields(db, taskId, fields)
    if (stage != null && stage !== task.stage) db.prepare('UPDATE tasks SET placed_stage = ?, placed_at = ? WHERE id = ?').run(stage, now, taskId)
  })()
  return getTask(db, taskId) ?? task
}

/** Deletes a task that never ran. The runs of others still count in Metrics and Grade history. */
export function deleteTask(db: Database.Database, projectPath: string, taskId: string): void {
  if (getTask(db, taskId)?.started === true) throw new Error('This task has runs, so it stays. Move it to Done instead.')
  db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId)
  rmSync(join(projectPath, '.shopfloor', 'task-images', taskId), { recursive: true, force: true })
}
