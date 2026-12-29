import type Database from 'better-sqlite3'
import type { CodeTaskFile, CourseCommand } from '../../shared/ipc-types'
import { readStageFiles } from './code-task-authoring-service'

// The check of a code task is a command from the course's file, and it can do
// anything the person can. `code_task_stages.command_allowed` says that the
// person agreed to it. `gradeStage`, the only place that runs one, refuses the
// others. What comes with Shopfloor or was written here is allowed when saved.

export const NOT_ALLOWED = 'This course may not run its command yet. Open the course and allow its commands first.'

function filesOf(folder: string | null): CodeTaskFile[] {
  const { starting, check } = readStageFiles(folder)
  return [...starting, ...check]
}

/** The commands of a course that the person has not agreed to yet, in the order of its lessons. */
export function listCommandsToAllow(db: Database.Database, courseId: string): CourseCommand[] {
  const rows = db
    .prepare(
      `SELECT code_task_stages.id AS stageId, lessons.title AS lessonTitle, code_task_stages.run_command AS command,
              code_task_stages.starting_files_ref AS folder
       FROM code_task_stages JOIN lessons ON lessons.id = code_task_stages.lesson_id
       WHERE lessons.course_id = ? AND code_task_stages.command_allowed = 0
       ORDER BY lessons.rowid, code_task_stages.stage_order`
    )
    .all(courseId) as Array<Omit<CourseCommand, 'files'> & { folder: string | null }>
  return rows.map(({ folder, ...command }) => ({ ...command, files: filesOf(folder) }))
}

/** Allows exactly the commands the person saw: one that changed since, or whose files did, stays blocked. */
export function allowCommands(db: Database.Database, courseId: string, commands: CourseCommand[]): void {
  const allow = db.prepare(
    `UPDATE code_task_stages SET command_allowed = 1
     WHERE id = ? AND run_command = ? AND lesson_id IN (SELECT id FROM lessons WHERE course_id = ?)`
  )
  db.transaction(() => {
    const now = new Map(listCommandsToAllow(db, courseId).map((c) => [c.stageId, c]))
    for (const { stageId, command, files } of commands) {
      if (JSON.stringify(now.get(stageId)?.files) === JSON.stringify(files)) allow.run(stageId, command, courseId)
    }
  })()
}
