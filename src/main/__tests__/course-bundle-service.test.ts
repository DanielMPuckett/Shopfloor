import { describe, it, expect } from 'vitest'
import { defined } from '@shared/testing/defined'
import { readFileSync, mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { getDatabase } from '../db/database'
import {
  exportCourse,
  exportCourseToFile,
  importCourseBundle,
  importCourseFromFile,
  getCourseSummary,
  type CourseBundle
} from '../courses/course-bundle-service'
import { createTutorRuleSet, getTutorRuleSet } from '../courses/tutor-rules-service'
import { saveLessonGraph } from '../courses/lesson-graph-service'
import { saveLessonBlocks, listLessonBlocks } from '../courses/lesson-content-service'

function makeDb() {
  return getDatabase(':memory:', 'global')
}

function seedCourse(db: ReturnType<typeof makeDb>, courseId: string, lessonIds: string[]): void {
  const now = Date.now()
  const defaultRef = createTutorRuleSet(db, [{ tier: 'locked', label: "Can't run outside sandbox" }])
  db.prepare(
    `INSERT INTO courses (id, title, description, version_stamp, sandbox_mode, default_tutor_rules_ref, created_at, updated_at)
     VALUES (?, 'Programming Fundamentals', 'desc', 'v0', 'sandbox', ?, ?, ?)`
  ).run(courseId, defaultRef, now, now)

  saveLessonGraph(
    db,
    courseId,
    lessonIds.map((id, i) => ({
      id,
      title: `Lesson ${i}`,
      optional: false,
      trackName: null,
      trackColor: null,
      completionKind: 'view' as const,
      joinType: 'and' as const,
      tutorRulesRef: null,
      layoutX: i * 200,
      layoutY: 0
    })),
    lessonIds.slice(1).map((id, i) => ({ fromLessonId: lessonIds[i], toLessonId: id }))
  )

  saveLessonBlocks(db, lessonIds[0], [{ kind: 'text', textBody: 'Hello world' }])
}

// Kept by nobody: these courses have no files.
const stagesDir = join(tmpdir(), 'shopfloor-course-stages')

describe('exportCourse / importCourseBundle — round trip', () => {
  it('exports a course to a self-contained bundle and re-imports it cleanly', () => {
    const exportDb = makeDb()
    const courseId = crypto.randomUUID()
    const lessonIds = [crypto.randomUUID(), crypto.randomUUID()]
    seedCourse(exportDb, courseId, lessonIds)

    const bundle = exportCourse(exportDb, courseId)

    // No external references — the whole course content, including the
    // referenced tutor rules, is embedded by value in the bundle object.
    expect(bundle.defaultTutorRules).toEqual([{ id: expect.any(String), tier: 'locked', label: "Can't run outside sandbox" }])
    expect(bundle.lessons).toHaveLength(2)
    expect(bundle.lessons[0].blocks[0].kind).toBe('text')

    // Re-import into a brand-new, empty database.
    const importDb = makeDb()
    const result = importCourseBundle(importDb, stagesDir, bundle)

    expect(result.courseId).toBe(courseId)
    expect(result.reconciliation).toEqual({ droppedLessonTitles: [], addedLessonCount: 2 })

    const summary = getCourseSummary(importDb, courseId)
    expect(summary?.title).toBe('Programming Fundamentals')
    expect(summary?.defaultTutorRulesRef).toBeTruthy()
    expect(getTutorRuleSet(importDb, defined(summary?.defaultTutorRulesRef))).toEqual([
      { id: expect.any(String), tier: 'locked', label: "Can't run outside sandbox" }
    ])

    const blocks = listLessonBlocks(importDb, lessonIds[0])
    expect(blocks[0].textBody).toBe('Hello world')

    exportDb.close()
    importDb.close()
  })

  it('round-trips through a real file on disk (exportCourseToFile / importCourseFromFile)', () => {
    const db = makeDb()
    const courseId = crypto.randomUUID()
    seedCourse(db, courseId, [crypto.randomUUID()])

    const dir = mkdtempSync(join(tmpdir(), 'shopfloor-course-bundle-'))
    const filePath = join(dir, 'course.json')

    const versionStamp = exportCourseToFile(db, courseId, filePath)
    expect(versionStamp).toBeTruthy()

    const raw = readFileSync(filePath, 'utf8')
    const parsed = JSON.parse(raw) as CourseBundle
    expect(parsed.course.id).toBe(courseId)

    const importDb = makeDb()
    const result = importCourseFromFile(importDb, stagesDir, filePath)
    expect(result.courseId).toBe(courseId)

    db.close()
    importDb.close()
  })
})

describe('importCourseBundle — version-update reconciliation (keep/drop by lesson ID)', () => {
  it('keeps completion progress for a lesson ID present in both versions, and drops progress for a removed lesson ID', () => {
    const db = makeDb()
    const courseId = crypto.randomUUID()
    const keptLessonId = crypto.randomUUID()
    const droppedLessonId = crypto.randomUUID()
    seedCourse(db, courseId, [keptLessonId, droppedLessonId])

    // Rename the dropped lesson so we can assert its title is reported.
    db.prepare(`UPDATE lessons SET title = 'Bonus: Deep dive' WHERE id = ?`).run(droppedLessonId)

    // Learner progress: enroll and complete both lessons.
    const now = Date.now()
    const enrollmentId = crypto.randomUUID()
    db.prepare(
      `INSERT INTO course_enrollments (id, course_id, started_at, updated_at) VALUES (?, ?, ?, ?)`
    ).run(enrollmentId, courseId, now, now)
    db.prepare(
      `INSERT INTO lesson_progress (id, enrollment_id, lesson_id, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), enrollmentId, keptLessonId, now, now, now)
    db.prepare(
      `INSERT INTO lesson_progress (id, enrollment_id, lesson_id, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(crypto.randomUUID(), enrollmentId, droppedLessonId, now, now, now)

    // A new version of the bundle drops `droppedLessonId` and adds a new lesson.
    const bundle = exportCourse(db, courseId)
    const addedLessonId = crypto.randomUUID()
    const updatedBundle: CourseBundle = {
      ...bundle,
      versionStamp: 'v2',
      lessons: [
        ...bundle.lessons.filter((l) => l.id !== droppedLessonId),
        {
          id: addedLessonId,
          title: 'New lesson',
          body: null,
          optional: false,
          trackName: null,
          trackColor: null,
          completionKind: 'view',
          joinType: 'and',
          tutorRules: null,
          layoutX: 400,
          layoutY: 0,
          stages: [],
          blocks: []
        }
      ],
      edges: []
    }

    const result = importCourseBundle(db, stagesDir, updatedBundle)

    expect(result.reconciliation.droppedLessonTitles).toEqual(['Bonus: Deep dive'])
    expect(result.reconciliation.addedLessonCount).toBe(1)

    // Kept lesson's progress survives (lesson row updated in place, not deleted).
    const keptProgress = db
      .prepare(`SELECT completed_at FROM lesson_progress WHERE enrollment_id = ? AND lesson_id = ?`)
      .get(enrollmentId, keptLessonId) as { completed_at: number } | undefined
    expect(keptProgress?.completed_at).toBe(now)

    // Dropped lesson's progress is gone (cascaded with the deleted lesson row).
    const droppedProgress = db
      .prepare(`SELECT 1 FROM lesson_progress WHERE enrollment_id = ? AND lesson_id = ?`)
      .get(enrollmentId, droppedLessonId)
    expect(droppedProgress).toBeUndefined()

    // The dropped lesson row itself is gone; the added one exists.
    expect(db.prepare(`SELECT 1 FROM lessons WHERE id = ?`).get(droppedLessonId)).toBeUndefined()
    expect(db.prepare(`SELECT 1 FROM lessons WHERE id = ?`).get(addedLessonId)).toBeTruthy()

    db.close()
  })
})
