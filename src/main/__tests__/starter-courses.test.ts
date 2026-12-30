import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { defined } from '@shared/testing/defined'
import type Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { getDatabase } from '../db/database'
import { seedStarterCourses } from '../courses/starter-courses'
import { getEnrollmentState, listCoursesForLearner } from '../courses/course-player-service'
import { getLessonGraph } from '../courses/lesson-graph-service'
import { listLessonBlocks } from '../courses/lesson-content-service'
import { getStageFiles, listStages, saveStages } from '../courses/code-task-authoring-service'

// ---------------------------------------------------------------------------
// M6-15 — the starter-course seed module itself: idempotent install, and
// that the shipped graph actually contains every structural item the
// ticket requires (AND-join, OR-join, optional lesson, branching track,
// multi-stage code task, both environments across the two courses, a
// tutor-rule override). The full learner-path walk is covered separately
// by `milestone-6-integration.test.ts`.
// ---------------------------------------------------------------------------

let db: Database.Database
let stagesRootDir: string

beforeEach(() => {
  db = getDatabase(':memory:', 'global')
  stagesRootDir = mkdtempSync(join(tmpdir(), 'shopfloor-starter-stages-'))
})

afterEach(() => {
  db.close()
  rmSync(stagesRootDir, { recursive: true, force: true, maxRetries: 5 })
})

describe('the course for beginners', () => {
  const ID = 'shopfloor-first-pipeline'
  const lessonsOf = (): Array<{ id: string; title: string }> =>
    db.prepare('SELECT id, title FROM lessons WHERE course_id = ? ORDER BY id').all(ID) as Array<{ id: string; title: string }>

  it('comes first in Learn, and its checks run without asking', () => {
    seedStarterCourses(db, stagesRootDir)
    expect(listCoursesForLearner(db)[0]).toMatchObject({ id: ID, source: 'set' })
    const stages = lessonsOf().flatMap((lesson) => listStages(db, lesson.id))
    expect(stages.length).toBeGreaterThan(0)
    const waiting = db
      .prepare(`SELECT COUNT(*) AS n FROM code_task_stages WHERE command_allowed = 0 AND lesson_id LIKE 'first-pipeline-%'`)
      .get() as { n: number }
    expect(waiting.n).toBe(0)
  })

  it('has something to do in every lesson', () => {
    seedStarterCourses(db, stagesRootDir)
    for (const { id, title } of lessonsOf()) {
      expect(listLessonBlocks(db, id).some(({ kind }) => kind !== 'text'), title).toBe(true)
    }
  })

  it('takes a new version of the course and keeps what was finished', () => {
    seedStarterCourses(db, stagesRootDir)
    const [first] = lessonsOf()
    const enrollment = getEnrollmentState(db, ID)
    db.prepare(
      `INSERT INTO lesson_progress (id, enrollment_id, lesson_id, completed_at, created_at, updated_at) VALUES ('p', ?, ?, 1, 1, 1)`
    ).run(enrollment.enrollmentId, first.id)
    db.prepare(`UPDATE courses SET version_stamp = 'older', title = 'Old title' WHERE id = ?`).run(ID)

    seedStarterCourses(db, stagesRootDir)

    expect(db.prepare('SELECT title FROM courses WHERE id = ?').get(ID)).toEqual({ title: 'Your first pipeline' })
    expect(db.prepare(`SELECT completed_at FROM lesson_progress WHERE id = 'p'`).get()).toEqual({ completed_at: 1 })
  })
})

describe('seedStarterCourses', () => {
  it('installs two "set" courses exercising both sandbox and real-project environments', () => {
    seedStarterCourses(db, stagesRootDir)
    const courses = listCoursesForLearner(db)
    const primary = courses.find((c) => c.id === 'starter-course-loops-and-tracks')
    const realProject = courses.find((c) => c.id === 'starter-course-real-project-refactor')

    expect(primary?.source).toBe('set')
    expect(realProject?.source).toBe('set')

    const primaryRow = db.prepare(`SELECT sandbox_mode FROM courses WHERE id = ?`).get(defined(primary).id) as {
      sandbox_mode: string
    }
    const realProjectRow = db.prepare(`SELECT sandbox_mode FROM courses WHERE id = ?`).get(defined(realProject).id) as {
      sandbox_mode: string
    }
    expect(primaryRow.sandbox_mode).toBe('sandbox')
    expect(realProjectRow.sandbox_mode).toBe('real-project')
  })

  it('is idempotent — calling it twice does not duplicate courses or lessons', () => {
    seedStarterCourses(db, stagesRootDir)
    seedStarterCourses(db, stagesRootDir)
    const courses = db.prepare(`SELECT COUNT(*) as n FROM courses`).get() as { n: number }
    expect(courses.n).toBe(3)
  })

  it('replaces the checks of earlier installs, which passed with nothing written', () => {
    seedStarterCourses(db, stagesRootDir)
    const lessonId = 'sc-primary-l3-count-items'
    const [old] = saveStages(db, lessonId, stagesRootDir, [{ runCommand: 'node -e "process.exit(0)"', hints: [] }])

    seedStarterCourses(db, stagesRootDir)

    const stages = listStages(db, lessonId)
    expect(stages.map((s) => s.runCommand)).toEqual(['node stage1.check.js', 'node stage2.check.js'])
    expect(stages.map((s) => s.id)).not.toContain(old.id)
    expect(getStageFiles(db, stages[0].id).starting.map((f) => f.path)).toEqual(['count.js'])
  })

  it('the primary course graph contains an AND-join, an OR-join, an optional lesson, and a branching track', () => {
    seedStarterCourses(db, stagesRootDir)
    const graph = getLessonGraph(db, 'starter-course-loops-and-tracks')

    expect(graph.nodes.some((n) => n.joinType === 'and' && n.id === 'sc-primary-l7-capstone')).toBe(true)
    expect(graph.nodes.some((n) => n.joinType === 'or' && n.id === 'sc-primary-l5-checkpoint')).toBe(true)
    expect(graph.nodes.some((n) => n.optional)).toBe(true)

    const tracks = new Set(graph.nodes.map((n) => n.trackName).filter((t): t is string => t != null))
    expect(tracks).toEqual(new Set(['Beginner', 'Fast-track']))

    // The branch diverges from one lesson and reconverges at another.
    const toBeginner = graph.edges.filter((e) => e.toLessonId === 'sc-primary-l4a-beginner')
    const toFast = graph.edges.filter((e) => e.toLessonId === 'sc-primary-l4b-fast')
    expect(toBeginner[0]?.fromLessonId).toBe(toFast[0]?.fromLessonId) // diverge from the same lesson
    const toCheckpoint = graph.edges.filter((e) => e.toLessonId === 'sc-primary-l5-checkpoint').map((e) => e.fromLessonId)
    expect(toCheckpoint.sort()).toEqual(['sc-primary-l4a-beginner', 'sc-primary-l4b-fast'].sort()) // reconverge
  })

  it('the code-task lesson has a 2+ stage multi-stage task and a lesson-level tutor-rules override', () => {
    seedStarterCourses(db, stagesRootDir)
    const stages = listStages(db, 'sc-primary-l3-count-items')
    expect(stages.length).toBeGreaterThanOrEqual(2)

    const graph = getLessonGraph(db, 'starter-course-loops-and-tracks')
    const codeTaskLesson = graph.nodes.find((n) => n.id === 'sc-primary-l3-count-items')
    const course = db.prepare(`SELECT default_tutor_rules_ref FROM courses WHERE id = ?`).get(
      'starter-course-loops-and-tracks'
    ) as { default_tutor_rules_ref: string | null }

    expect(codeTaskLesson?.tutorRulesRef).toBeTypeOf('string')
    expect(codeTaskLesson?.tutorRulesRef).not.toBe(course.default_tutor_rules_ref) // independent override, not inherited
  })
})
