import { rmSync } from 'fs'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { getStageFiles, listStages, saveStageFiles, saveStages } from './code-task-authoring-service'
import { setCourseSandboxMode } from './code-task-execution-service'
import { getCourseSummary, setCourseDefaultTutorRulesRef } from './course-bundle-service'
import { getTrackDefinitions, saveTrackDefinitions } from './course-settings-service'
import { listLessonBlocks, saveLessonBlocks } from './lesson-content-service'
import { getLessonGraph, saveLessonGraph } from './lesson-graph-service'
import { createTutorRuleSet, getTutorRuleSet } from './tutor-rules-service'

// Making, copying and removing the person's own courses. A course that comes
// with Shopfloor is copied, never changed: an update of the app may replace it.

const BUILT_IN = 'This course comes with Shopfloor and cannot be changed. Make a copy of it to edit.'

export function assertCourseEditable(db: Database.Database, courseId: string): void {
  const course = getCourseSummary(db, courseId)
  if (course == null) throw new Error('This course no longer exists.')
  if (course.source === 'set') throw new Error(BUILT_IN)
}

/** For a lesson that isn't there there is nothing to protect. */
export function assertLessonEditable(db: Database.Database, lessonId: string): void {
  const row = db.prepare(`SELECT course_id FROM lessons WHERE id = ?`).get(lessonId) as { course_id: string } | undefined
  if (row != null) assertCourseEditable(db, row.course_id)
}

export function assertStageEditable(db: Database.Database, stageId: string): void {
  const row = db.prepare(`SELECT lesson_id FROM code_task_stages WHERE id = ?`).get(stageId) as { lesson_id: string } | undefined
  if (row != null) assertLessonEditable(db, row.lesson_id)
}

export function assertTutorRulesEditable(db: Database.Database, ruleSetId: string): void {
  const used = db
    .prepare(
      `SELECT courses.id FROM courses LEFT JOIN lessons ON lessons.course_id = courses.id
       WHERE courses.source = 'set' AND (courses.default_tutor_rules_ref = ? OR lessons.tutor_rules_ref = ?)`
    )
    .get(ruleSetId, ruleSetId)
  if (used != null) throw new Error(BUILT_IN)
}

function insertCourse(db: Database.Database, title: string, description: string | null): string {
  const id = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    `INSERT INTO courses (id, title, description, version_stamp, made_here, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)`
  ).run(id, title, description, crypto.randomUUID(), now, now)
  return id
}

/** Makes an empty course and returns its id. */
export function createCourse(db: Database.Database, title: string): string {
  return insertCourse(db, title, null)
}

export function updateCourse(db: Database.Database, courseId: string, details: { title: string; description: string }): void {
  db.prepare(`UPDATE courses SET title = ?, description = ?, updated_at = ? WHERE id = ?`).run(
    details.title.trim() === '' ? 'Untitled course' : details.title.trim(),
    details.description.trim() === '' ? null : details.description.trim(),
    Date.now(),
    courseId
  )
}

function copyRules(db: Database.Database, ruleSetId: string | null): string | null {
  const rules = ruleSetId == null ? undefined : getTutorRuleSet(db, ruleSetId)
  return rules == null ? null : createTutorRuleSet(db, rules)
}

/** Copies a whole course, code task files included, and returns the id of the copy. Progress stays behind. */
export function copyCourse(db: Database.Database, stagesRootDir: string, courseId: string): string {
  const course = getCourseSummary(db, courseId)
  if (course == null) throw new Error('This course no longer exists.')

  return db.transaction(() => {
    const copyId = insertCourse(db, `${course.title} (copy)`, course.description)
    setCourseSandboxMode(db, copyId, course.sandboxMode === 'real-project' ? 'real-project' : 'sandbox')
    saveTrackDefinitions(db, copyId, getTrackDefinitions(db, courseId))
    const rules = copyRules(db, course.defaultTutorRulesRef)
    if (rules != null) setCourseDefaultTutorRulesRef(db, copyId, rules)

    const { nodes, edges } = getLessonGraph(db, courseId)
    const newIds = new Map(nodes.map((n) => [n.id, crypto.randomUUID() as string]))
    const newId = (id: string): string => newIds.get(id) ?? id
    saveLessonGraph(
      db,
      copyId,
      nodes.map((n) => ({ ...n, id: newId(n.id), tutorRulesRef: copyRules(db, n.tutorRulesRef) })),
      edges.map((e) => ({ fromLessonId: newId(e.fromLessonId), toLessonId: newId(e.toLessonId) }))
    )

    for (const { id } of nodes) {
      const blocks = listLessonBlocks(db, id)
      saveLessonBlocks(
        db,
        newId(id),
        blocks.map((b) => ({ ...b, codeTaskLessonId: b.codeTaskLessonId == null ? undefined : newId(b.codeTaskLessonId) }))
      )
      const stages = listStages(db, id)
      const copies = saveStages(
        db,
        newId(id),
        stagesRootDir,
        stages.map(({ testPath, runCommand, hints }) => ({ testPath, runCommand, hints }))
      )
      stages.forEach((stage, i) => {
        saveStageFiles(db, stagesRootDir, copies[i].id, getStageFiles(db, stage.id))
        // A copy is no way around agreeing to the commands of an imported course.
        db.prepare(
          `UPDATE code_task_stages SET command_allowed = (SELECT command_allowed FROM code_task_stages WHERE id = ?) WHERE id = ?`
        ).run(stage.id, copies[i].id)
      })
    }
    return copyId
  })()
}

/** Removes a course with its lessons, the progress in it, its files and the project its code tasks ran in. */
export function deleteCourse(db: Database.Database, stagesRootDir: string, courseId: string): void {
  const lessonIds = getLessonGraph(db, courseId).nodes.map((n) => n.id)
  db.transaction(() => {
    const sandbox = db.prepare(`SELECT sandbox_project_id AS id FROM course_enrollments WHERE course_id = ?`).get(courseId) as
      | { id: string | null }
      | undefined
    db.prepare(`DELETE FROM courses WHERE id = ?`).run(courseId)
    if (sandbox?.id != null) db.prepare(`DELETE FROM projects WHERE id = ?`).run(sandbox.id)
  })()
  for (const id of lessonIds) rmSync(join(stagesRootDir, id), { recursive: true, force: true })
}
