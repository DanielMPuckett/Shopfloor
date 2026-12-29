import type Database from 'better-sqlite3'
import type { TaskImage } from '../../shared/ipc-types'
import { storeImages, type ImageInput } from '../stored-images'

/** Keeps the images attached to a new task. */
export function saveTaskImages(db: Database.Database, projectPath: string, taskId: string, images: ImageInput[]): void {
  const insert = db.prepare(
    `INSERT INTO task_images (id, task_id, filename, file_path, created_at) VALUES (?, ?, ?, ?, ?)`
  )
  for (const { name, filePath } of storeImages(projectPath, ['task-images', taskId], images)) {
    insert.run(crypto.randomUUID(), taskId, name, filePath, Date.now())
  }
}

export function getTaskImages(db: Database.Database, taskId: string): TaskImage[] {
  const rows = db
    .prepare('SELECT * FROM task_images WHERE task_id = ? ORDER BY created_at, rowid')
    .all(taskId) as Array<{ id: string; task_id: string; filename: string; file_path: string; created_at: number }>

  return rows.map((r) => ({
    id: r.id,
    taskId: r.task_id,
    filename: r.filename,
    filePath: r.file_path,
    createdAt: r.created_at
  }))
}
