import type Database from 'better-sqlite3'
import type { Task } from '../../shared/ipc-types'

interface TaskRow {
  id: string
  project_id: string
  title: string
  description: string | null
  status: string
  created_at: number
  updated_at: number
  source_issue_number: number | null
  source_issue_url: string | null
}

// A task's status is read from its latest run instead of being stored, so it
// can't fall behind when a run ends in a crash. `runs` has no creation time;
// rowid is its insertion order. `tasks.status` is no longer read.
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
    END AS status
  FROM tasks t
  LEFT JOIN runs r ON r.rowid = (SELECT MAX(latest.rowid) FROM runs latest WHERE latest.task_id = t.id)`

function rowToTask(row: TaskRow): Task {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description ?? '',
    status: row.status as Task['status'],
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
  return rows.map(rowToTask)
}

export function getTask(db: Database.Database, taskId: string): Task | null {
  const row = db.prepare(`${SELECT_TASKS} WHERE t.id = ?`).get(taskId) as TaskRow | undefined
  return row != null ? rowToTask(row) : null
}
