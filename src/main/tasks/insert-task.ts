import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'

export interface NewTask {
  title: string
  description: string
  sourceIssueNumber?: number
  sourceIssueUrl?: string
}

/** Puts a new task at the top of the backlog and returns its id. */
export function insertTask(db: Database.Database, projectId: string, { title, description, sourceIssueNumber, sourceIssueUrl }: NewTask): string {
  const id = randomUUID()
  const now = Date.now()
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at, source_issue_number, source_issue_url, position)
     VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, (SELECT COALESCE(MIN(position), 1) - 1 FROM tasks))`
  ).run(id, projectId, title, description, now, now, sourceIssueNumber ?? null, sourceIssueUrl ?? null)
  return id
}
