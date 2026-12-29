import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type Database from 'better-sqlite3'
import { mkdtempSync, writeFileSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { getDatabase } from '../db/database'
import {
  listCoursesForLearner,
  setCourseSource,
  getPlayerSidebar,
  chooseTrack,
  markLessonComplete,
  getEnrollmentState,
  getRealProjectForEnrollment,
  setRealProjectForEnrollment,
  importCourseFromFileWithNotice
} from '../courses/course-player-service'
import { exportCourseToFile, type CourseBundle } from '../courses/course-bundle-service'
import { ensureEnrollment } from '../courses/code-task-execution-service'

// ---------------------------------------------------------------------------
// M6-14 (Phase 5) — unit coverage for the sidebar-flattening algorithm (the
// single most product-sensitive piece of logic left in the milestone per
// the handoff's own framing) and the rest of `course-player-service.ts`.
// ---------------------------------------------------------------------------

let db: Database.Database

beforeEach(() => {
  db = getDatabase(':memory:', 'global')
})

afterEach(() => {
  db.close()
})

function insertCourse(id: string, sandboxMode: 'sandbox' | 'real-project' = 'sandbox'): void {
  const now = Date.now()
  db.prepare(
    `INSERT INTO courses (id, title, description, version_stamp, sandbox_mode, created_at, updated_at)
     VALUES (?, 'Course', NULL, 'v1', ?, ?, ?)`
  ).run(id, sandboxMode, now, now)
}

function insertLesson(
  id: string,
  courseId: string,
  opts: Partial<{
    title: string
    joinType: 'and' | 'or'
    trackName: string | null
    trackColor: string | null
    completionKind: 'code-task' | 'quiz' | 'view'
  }> = {}
): void {
  const now = Date.now()
  db.prepare(
    `INSERT INTO lessons (id, course_id, title, join_type, track_name, track_color, completion_kind, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    courseId,
    opts.title ?? id,
    opts.joinType ?? 'and',
    opts.trackName ?? null,
    opts.trackColor ?? null,
    opts.completionKind ?? 'view',
    now,
    now
  )
}

function insertEdge(from: string, to: string): void {
  db.prepare(`INSERT INTO lesson_unlock_edges (id, from_lesson_id, to_lesson_id, created_at) VALUES (?, ?, ?, ?)`).run(
    crypto.randomUUID(),
    from,
    to,
    Date.now()
  )
}

// Kept by nobody: these courses have no files.
const stagesDir = join(tmpdir(), 'shopfloor-course-stages')

describe('getPlayerSidebar — AND/OR joins, optional lessons, ordering', () => {
  it('a simple linear course: done -> current -> available -> locked (AND-join of one)', () => {
    const courseId = 'c1'
    insertCourse(courseId)
    insertLesson('l1', courseId, { title: 'Intro' })
    insertLesson('l2', courseId, { title: 'Next' })
    insertLesson('l3', courseId, { title: 'Last' })
    insertEdge('l1', 'l2')
    insertEdge('l2', 'l3')

    markLessonComplete(db, courseId, 'l1')

    const sidebar = getPlayerSidebar(db, courseId)
    const byId = Object.fromEntries(sidebar.lessons.map((l) => [l.id, l.status]))
    expect(byId.l1).toBe('done')
    expect(byId.l2).toBe('current')
    expect(byId.l3).toBe('locked')
    expect(sidebar.lessons.map((l) => l.id)).toEqual(['l1', 'l2', 'l3'])
  })

  it('an AND-join only unlocks once every prerequisite is done', () => {
    const courseId = 'c2'
    insertCourse(courseId)
    insertLesson('a', courseId)
    insertLesson('b', courseId)
    insertLesson('converge', courseId, { joinType: 'and' })
    insertEdge('a', 'converge')
    insertEdge('b', 'converge')

    markLessonComplete(db, courseId, 'a')
    let sidebar = getPlayerSidebar(db, courseId)
    expect(sidebar.lessons.find((l) => l.id === 'converge')?.status).toBe('locked')

    markLessonComplete(db, courseId, 'b')
    sidebar = getPlayerSidebar(db, courseId)
    expect(sidebar.lessons.find((l) => l.id === 'converge')?.status).toBe('current')
  })

  it('an OR-join unlocks once ANY ONE prerequisite is done', () => {
    const courseId = 'c3'
    insertCourse(courseId)
    insertLesson('a', courseId)
    insertLesson('b', courseId)
    insertLesson('converge', courseId, { joinType: 'or' })
    insertEdge('a', 'converge')
    insertEdge('b', 'converge')

    markLessonComplete(db, courseId, 'a')
    const sidebar = getPlayerSidebar(db, courseId)
    // 'a' is done, 'b' is available (no incoming edges), 'converge' is
    // available-but-not-yet-current since 'b' comes first topologically
    // and is itself the first 'available' lesson.
    expect(sidebar.lessons.find((l) => l.id === 'converge')?.status).not.toBe('locked')
  })

  it('a lesson with zero incoming edges is always available, never locked', () => {
    const courseId = 'c4'
    insertCourse(courseId)
    insertLesson('standalone', courseId)
    const sidebar = getPlayerSidebar(db, courseId)
    expect(sidebar.lessons[0].status).not.toBe('locked')
  })
})

describe('getPlayerSidebar — track filtering, choice, and continuity', () => {
  it('surfaces an explicit track-choice point when 2+ tracks become available and none is chosen', () => {
    const courseId = 'c5'
    insertCourse(courseId)
    insertLesson('hub', courseId, { title: 'Hub' })
    insertLesson('beginnerPath', courseId, { title: 'Beginner lesson', trackName: 'Beginner', trackColor: '#5aa9e6' })
    insertLesson('fastPath', courseId, { title: 'Fast lesson', trackName: 'Fast-track', trackColor: '#e4572e' })
    insertEdge('hub', 'beginnerPath')
    insertEdge('hub', 'fastPath')
    markLessonComplete(db, courseId, 'hub') // the branch point itself is already done

    const sidebar = getPlayerSidebar(db, courseId)
    expect(sidebar.trackChoice).not.toBeNull()
    expect(sidebar.trackChoice?.afterLessonId).toBe('hub')
    expect(sidebar.trackChoice?.tracks.map((t) => t.name).sort()).toEqual(['Beginner', 'Fast-track'])

    // Both branches are shown (no track chosen yet) — a learner should see
    // the choice, not have one picked for them.
    expect(sidebar.lessons.map((l) => l.id)).toEqual(expect.arrayContaining(['beginnerPath', 'fastPath']))
  })

  it('filters the sidebar to only the chosen track once chosen, no choice point afterward', () => {
    const courseId = 'c6'
    insertCourse(courseId)
    insertLesson('hub', courseId, { title: 'Hub' })
    insertLesson('beginnerPath', courseId, { trackName: 'Beginner', trackColor: '#5aa9e6' })
    insertLesson('fastPath', courseId, { trackName: 'Fast-track', trackColor: '#e4572e' })
    insertEdge('hub', 'beginnerPath')
    insertEdge('hub', 'fastPath')
    markLessonComplete(db, courseId, 'hub')

    chooseTrack(db, courseId, 'Beginner')
    const sidebar = getPlayerSidebar(db, courseId)
    expect(sidebar.trackChoice).toBeNull()
    expect(sidebar.lessons.map((l) => l.id)).toContain('beginnerPath')
    expect(sidebar.lessons.map((l) => l.id)).not.toContain('fastPath')
  })

  it('preserves and still shows a DONE lesson from a track the learner has since left (grill decision #25)', () => {
    const courseId = 'c7'
    insertCourse(courseId)
    insertLesson('hub', courseId)
    insertLesson('fastDone', courseId, { trackName: 'Fast-track', trackColor: '#e4572e' })
    insertLesson('beginnerPath', courseId, { trackName: 'Beginner', trackColor: '#5aa9e6' })
    insertEdge('hub', 'fastDone')
    insertEdge('hub', 'beginnerPath')
    markLessonComplete(db, courseId, 'hub')
    markLessonComplete(db, courseId, 'fastDone') // progress made on the fast track...

    chooseTrack(db, courseId, 'Beginner') // ...then the learner switches off it.

    const sidebar = getPlayerSidebar(db, courseId)
    const fastEntry = sidebar.lessons.find((l) => l.id === 'fastDone')
    expect(fastEntry).toBeDefined() // still visible for continuity
    expect(fastEntry?.status).toBe('done') // progress preserved, not deleted
  })

  it('reconvergence: a shared lesson with no track is always visible regardless of chosen track', () => {
    const courseId = 'c8'
    insertCourse(courseId)
    insertLesson('hub', courseId)
    insertLesson('beginnerPath', courseId, { trackName: 'Beginner' })
    insertLesson('shared', courseId, { joinType: 'or' }) // no track — convergence lesson
    insertEdge('hub', 'beginnerPath')
    insertEdge('beginnerPath', 'shared')
    markLessonComplete(db, courseId, 'hub')
    chooseTrack(db, courseId, 'Beginner')

    const sidebar = getPlayerSidebar(db, courseId)
    expect(sidebar.lessons.map((l) => l.id)).toContain('shared')
  })
})

describe('listCoursesForLearner — progress, never XP', () => {
  it('reports total/completed lesson counts and the set/imported source', () => {
    const courseId = 'c9'
    insertCourse(courseId)
    insertLesson('l1', courseId)
    insertLesson('l2', courseId)
    markLessonComplete(db, courseId, 'l1')
    setCourseSource(db, courseId, 'set')

    const list = listCoursesForLearner(db)
    const entry = list.find((c) => c.id === courseId)
    expect(entry).toMatchObject({ totalLessons: 2, completedLessons: 1, source: 'set' })
  })

  it('defaults to "imported" for a course never explicitly marked "set"', () => {
    const courseId = 'c10'
    insertCourse(courseId)
    const list = listCoursesForLearner(db)
    expect(list.find((c) => c.id === courseId)?.source).toBe('imported')
  })
})

describe('real-project link (M6-14 gap close)', () => {
  it('resolves null until a project is chosen, then resolves the real path', () => {
    const courseId = 'c11'
    insertCourse(courseId, 'real-project')
    ensureEnrollment(db, courseId)
    expect(getRealProjectForEnrollment(db, courseId)).toBeNull()

    const now = Date.now()
    db.prepare(`INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, 'P', '/p', ?, ?)`).run(
      'proj-1',
      now,
      now
    )
    setRealProjectForEnrollment(db, courseId, 'proj-1')

    expect(getRealProjectForEnrollment(db, courseId)).toEqual({ projectId: 'proj-1', projectPath: '/p' })
    expect(getEnrollmentState(db, courseId).realProjectId).toBe('proj-1')
  })
})

describe('importCourseFromFileWithNotice — isReimport detection', () => {
  it('is false for a brand-new course and true for a true re-import', () => {
    const courseId = 'c12'
    insertCourse(courseId)
    insertLesson('l1', courseId, { title: 'Lesson one' })

    const dir = mkdtempSync(join(tmpdir(), 'shopfloor-player-'))
    const filePath = join(dir, 'course.json')
    exportCourseToFile(db, courseId, filePath)

    // A brand-new course (a different id, with its own distinct lesson id —
    // lesson ids are globally unique, same invariant every other M6-04 test
    // relies on) is NOT a reimport.
    const freshBundle = JSON.parse(readFileSync(filePath, 'utf8')) as CourseBundle
    const freshBundleRemapped: CourseBundle = {
      ...freshBundle,
      course: { ...freshBundle.course, id: 'c13' },
      lessons: freshBundle.lessons.map((l) => ({ ...l, id: `c13-${l.id}` })),
      edges: []
    }
    writeFileSync(filePath, JSON.stringify(freshBundleRemapped))
    const freshResult = importCourseFromFileWithNotice(db, stagesDir, filePath)
    expect(freshResult.isReimport).toBe(false)

    // Re-importing over the SAME course id (c12) is a true reimport.
    exportCourseToFile(db, courseId, filePath)
    const reimportResult = importCourseFromFileWithNotice(db, stagesDir, filePath)
    expect(reimportResult.isReimport).toBe(true)
    expect(reimportResult.courseId).toBe(courseId)
  })
})
