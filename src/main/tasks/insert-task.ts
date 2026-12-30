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
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at, source_issue_number, source_issue_url, position, seen_stage, seen_event)
     VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, (SELECT COALESCE(MIN(position), 1) - 1 FROM tasks),
       (SELECT s.name FROM board_moves m JOIN board_stages s ON s.id = m.stage_id WHERE m.event = 'new'), ' new')`
  ).run(id, projectId, title, description, now, now, sourceIssueNumber ?? null, sourceIssueUrl ?? null)
  return id
}
