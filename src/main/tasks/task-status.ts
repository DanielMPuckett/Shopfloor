import type Database from 'better-sqlite3'
import { rmSync } from 'fs'
import { join } from 'path'
import { listAttachedItems } from './task-items'
import type { Task, TaskChanges, TaskStage } from '../../shared/ipc-types'

interface TaskRow {
  id: string
  project_id: string
  title: string
  description: string | null
  status: string
  stage: string
  started: number
  no_changes: number
  created_at: number
  updated_at: number
  source_issue_number: number | null
  source_issue_url: string | null
}

// A task's status is read from its latest run instead of being stored, so it
// can't fall behind when a run ends in a crash. `runs` has no creation time;
// rowid is its insertion order. `tasks.status` is no longer read.
//
// The board column comes from the same run. A person can put a task elsewhere,
// which holds until its run ends or is merged after that, or a new one starts.
const SELECT_TASKS = `
  SELECT t.id, t.project_id, t.title, t.description, t.created_at, t.source_issue_number, t.source_issue_url,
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
      WHEN r.id IS NULL THEN COALESCE(t.placed_stage, 'backlog')
      WHEN r.status NOT IN ('success', 'failed') THEN
        CASE WHEN EXISTS (SELECT 1 FROM run_pauses p WHERE p.run_id = r.id AND p.resolved_at IS NULL)
          THEN 'needs-you' ELSE 'running' END
      WHEN t.placed_at >= MAX(COALESCE(r.completed_at, 0), COALESCE(m.merged_at, 0)) THEN t.placed_stage
      WHEN m.run_id IS NOT NULL THEN 'done'
      WHEN r.stopped = 1 THEN 'backlog'
      WHEN r.status = 'failed' OR r.no_changes = 1 THEN 'needs-you'
      WHEN r.branch_name IS NOT NULL THEN 'in-review'
      ELSE 'done'
    END AS stage
  FROM tasks t
  LEFT JOIN runs r ON r.rowid = (SELECT MAX(latest.rowid) FROM runs latest WHERE latest.task_id = t.id)
  LEFT JOIN run_merges m ON m.run_id = r.id`

function rowToTask(row: TaskRow): Task {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description ?? '',
    status: row.status as Task['status'],
    stage: row.stage as TaskStage,
    started: row.started === 1,
    noChanges: row.no_changes === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sourceIssueNumber: row.source_issue_number,
    sourceIssueUrl: row.source_issue_url
  }
}

/** A project's tasks, newest first. Leaves out those that Shopfloor made itself, such as for an evaluation. */
export function listTasks(db: Database.Database, projectId: string): Task[] {
  const rows = db
    .prepare(`${SELECT_TASKS} WHERE t.project_id = ? AND t.is_evaluation = 0 ORDER BY t.created_at DESC`)
    .all(projectId) as TaskRow[]
  const items = listAttachedItems(db, projectId)
  return rows.map((row) => {
    const attached = items.get(row.id)
    return attached != null ? { ...rowToTask(row), items: attached } : rowToTask(row)
  })
}

export function getTask(db: Database.Database, taskId: string): Task | null {
  const row = db.prepare(`${SELECT_TASKS} WHERE t.id = ?`).get(taskId) as TaskRow | undefined
  return row != null ? rowToTask(row) : null
}

/** Changes a task's text, or puts it in another column of the board. */
export function updateTask(db: Database.Database, taskId: string, { title, description, stage }: TaskChanges): Task {
  const task = getTask(db, taskId)
  if (task == null) throw new Error('This task is no longer there.')
  if (title?.trim() === '') throw new Error('A task needs a title.')
  const now = Date.now()
  db.prepare('UPDATE tasks SET title = ?, description = ?, updated_at = ? WHERE id = ?').run(
    title?.trim() ?? task.title, description ?? task.description, now, taskId
  )
  if (stage != null && stage !== task.stage) {
    if (task.started && ['waiting', 'running', 'needs-you'].includes(task.status)) {
      throw new Error(`"${task.title}" has a run going. Stop the run before you move it.`)
    }
    db.prepare('UPDATE tasks SET placed_stage = ?, placed_at = ? WHERE id = ?').run(stage, now, taskId)
  }
  return getTask(db, taskId) ?? task
}

/** Deletes a task that never ran. The runs of others still count in Metrics and Grade history. */
export function deleteTask(db: Database.Database, projectPath: string, taskId: string): void {
  if (getTask(db, taskId)?.started === true) throw new Error('This task has runs, so it stays. Move it to Done instead.')
  db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId)
  rmSync(join(projectPath, '.shopfloor', 'task-images', taskId), { recursive: true, force: true })
}
