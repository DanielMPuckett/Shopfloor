import type Database from 'better-sqlite3'
import { ipcMain } from 'electron'
import { IPC_CHANNELS, type ToolLessonProgress } from '../../shared/ipc-types'

/** How far the person is in the lessons of the tools. `db` is the one for all projects. */
export function registerToolLessonHandlers(db: Database.Database): void {
  ipcMain.handle(IPC_CHANNELS.TOOL_LESSONS_PROGRESS, (): ToolLessonProgress[] =>
    db.prepare('SELECT lesson_id AS lessonId, steps_done AS stepsDone, finished_at AS finishedAt FROM tool_lesson_progress').all() as ToolLessonProgress[]
  )
  ipcMain.handle(IPC_CHANNELS.TOOL_LESSONS_SAVE, (_event, lessonId: string, stepsDone: number, finished: boolean): void => {
    // A finished lesson stays finished when it is done again
    db.prepare(
      `INSERT INTO tool_lesson_progress (lesson_id, steps_done, finished_at) VALUES (?, ?, ?)
       ON CONFLICT (lesson_id) DO UPDATE SET steps_done = excluded.steps_done, finished_at = COALESCE(finished_at, excluded.finished_at)`
    ).run(lessonId, stepsDone, finished ? Date.now() : null)
  })
}
