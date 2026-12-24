import { mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import type Database from 'better-sqlite3'
import type { TaskImage } from '../../shared/ipc-types'

// ---------------------------------------------------------------------------
// Persists images attached to a task at submission time. TaskSubmitForm.tsx
// already sends these as { name, dataUrl } pairs — image bytes are decoded
// from the data URL and written to disk under the project's own runtime
// directory; only the resulting path is stored in the task_images table,
// never inline base64 (matches the comment already on that table's migration).
// ---------------------------------------------------------------------------

export interface TaskImageInput {
  name: string
  dataUrl: string
}

function decodeDataUrl(dataUrl: string): Buffer {
  const commaIndex = dataUrl.indexOf(',')
  const base64 = commaIndex === -1 ? dataUrl : dataUrl.slice(commaIndex + 1)
  return Buffer.from(base64, 'base64')
}

export function saveTaskImages(
  db: Database.Database,
  projectPath: string,
  taskId: string,
  images: TaskImageInput[]
): void {
  if (images.length === 0) return

  const dir = join(projectPath, '.shopfloor', 'task-images', taskId)
  mkdirSync(dir, { recursive: true })

  const insert = db.prepare(
    `INSERT INTO task_images (id, task_id, filename, file_path, created_at) VALUES (?, ?, ?, ?, ?)`
  )

  for (const image of images) {
    const filePath = join(dir, image.name)
    writeFileSync(filePath, decodeDataUrl(image.dataUrl))
    insert.run(crypto.randomUUID(), taskId, image.name, filePath, Date.now())
  }
}

export function getTaskImages(db: Database.Database, taskId: string): TaskImage[] {
  const rows = db
    .prepare('SELECT * FROM task_images WHERE task_id = ? ORDER BY created_at ASC')
    .all(taskId) as Array<{ id: string; task_id: string; filename: string; file_path: string; created_at: number }>

  return rows.map((r) => ({
    id: r.id,
    taskId: r.task_id,
    filename: r.filename,
    filePath: r.file_path,
    createdAt: r.created_at
  }))
}
