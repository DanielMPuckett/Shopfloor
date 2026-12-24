import type Database from 'better-sqlite3'
import type { ImprovementNotification } from '../../shared/ipc-types'

interface NotificationRow {
  id: string
  run_id: string
  dimension: string
  grade: string
  suggested_action: string
  created_at: number
}

export function listNotifications(db: Database.Database, projectId: string): ImprovementNotification[] {
  const rows = db
    .prepare(
      `SELECT id, run_id, dimension, grade, suggested_action, created_at FROM notifications
       WHERE project_id = ? AND dismissed_at IS NULL ORDER BY created_at DESC`
    )
    .all(projectId) as NotificationRow[]
  return rows.map((r) => ({
    id: r.id,
    runId: r.run_id,
    dimension: r.dimension,
    grade: r.grade,
    suggestedAction: r.suggested_action,
    createdAt: r.created_at
  }))
}

export function dismissNotification(db: Database.Database, id: string): void {
  db.prepare('UPDATE notifications SET dismissed_at = ? WHERE id = ?').run(Date.now(), id)
}
