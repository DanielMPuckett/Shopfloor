import type Database from 'better-sqlite3'
import type { AgentMessage } from '../../shared/ipc-types'
import { storeImages } from '../stored-images'

/** Keeps something that a step of a run reported, with its images as files. */
export function insertMessage(
  db: Database.Database,
  projectPath: string,
  runId: string,
  stepName: string,
  role: AgentMessage['role'],
  type: AgentMessage['type'],
  content: string,
  rawImages?: Array<{ name: string; dataUrl: string }>
): AgentMessage {
  const id = crypto.randomUUID()
  const timestamp = Date.now()
  const images =
    rawImages != null && rawImages.length > 0
      ? storeImages(projectPath, ['step-output-images', runId, id], rawImages)
      : undefined
  db.prepare(
    `INSERT INTO agent_messages (id, run_id, step_name, role, type, content, timestamp, images)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, runId, stepName, role, type, content, timestamp, images != null ? JSON.stringify(images) : null)
  return { id, runId, stepName, role, type, content, timestamp, images }
}

/** What the steps of a run reported, oldest first. */
export function getRunMessages(db: Database.Database, runId: string): AgentMessage[] {
  const rows = db
    .prepare(
      `SELECT id, run_id AS runId, step_name AS stepName, role, type, content, timestamp, images
       FROM agent_messages WHERE run_id = ? ORDER BY timestamp, rowid`
    )
    .all(runId) as Array<Omit<AgentMessage, 'images'> & { images: string | null }>
  return rows.map(({ images, ...message }) =>
    images == null ? message : { ...message, images: JSON.parse(images) as AgentMessage['images'] }
  )
}
