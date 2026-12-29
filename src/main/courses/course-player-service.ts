import type Database from 'better-sqlite3'
import { ensureEnrollment, type ExecutionProject } from './code-task-execution-service'
import { readFileSync } from 'fs'
import { importCourseBundle, type CourseBundle, type CourseImportResult } from './course-bundle-service'

// ---------------------------------------------------------------------------
// M6-14 (Phase 5, final) — the course list/player's own backend logic:
// `/learn`'s course list with progress (CourseList.stories.tsx), and the
// player sidebar's flattening of the author-defined, non-linear unlock graph
// (lesson-graph-service.ts) into the single, already-resolved path a
// specific learner is actually on (CoursePlayer.stories.tsx) — the one piece
// the UX round explicitly left "unsolved" for the engineer (see that story
// file's "Open questions" section). Kept in its own module per the handoff's
// explicit instruction ("keep it out of the React component, it's complex
// enough to deserve its own tested module").
//
// Sidebar-flattening algorithm (handoff's concrete spec, grill decisions
// #15/#20/#21/#25):
//   1. Status per lesson: 'done' (a completed lesson_progress row) ->
//      'available'/'locked' from the AND/OR prerequisite rule on the FULL
//      graph (not the track-filtered one — a prerequisite from another
//      track still counts) -> the first 'available' lesson in topological
//      order is promoted to 'current'.
//   2. Track filtering for DISPLAY only (after status is computed): a
//      lesson is shown if it has no track, is on the learner's current
//      track, no track has been chosen yet, OR it's already done (so a
//      learner who switched off a track still sees their own history on
//      it — grill decision #25's "preserved, not deleted" continuity rule).
//   3. Track-choice: when the 'current' lesson's available next lessons
//      span 2+ distinct non-null tracks and no track is chosen yet, that's
//      surfaced as an explicit choice point (grill decision #21) rather
//      than auto-assigned.
//   4. Ordering: a topological walk from zero-incoming-edge lessons over
//      the (unfiltered) edge set, so "locked ahead" still reads correctly
//      on a non-linear graph.
// ---------------------------------------------------------------------------

export type SidebarLessonStatus = 'done' | 'current' | 'available' | 'locked'

export interface SidebarLessonEntry {
  id: string
  title: string
  status: SidebarLessonStatus
  trackName: string | null
  trackColor: string | null
  completionKind: 'code-task' | 'quiz' | 'view'
}

export interface PlayerTrackChoice {
  afterLessonId: string
  tracks: Array<{ name: string; color: string | null }>
}

export interface PlayerSidebar {
  courseTitle: string
  lessons: SidebarLessonEntry[]
  trackChoice: PlayerTrackChoice | null
  currentTrack: string | null
  totalLessons: number
  completedLessons: number
  courseComplete: boolean
}

export interface LearnerCourseSummary {
  id: string
  title: string
  description: string | null
  source: 'set' | 'imported' | 'own'
  /** The lessons to finish: not the optional ones, and not those of a track the learner didn't choose. */
  totalLessons: number
  completedLessons: number
}

export interface EnrollmentState {
  enrollmentId: string
  currentTrack: string | null
  realProjectId: string | null
  lastSeenVersionStamp: string | null
}

interface LessonRow {
  id: string
  course_id: string
  title: string
  optional: number
  track_name: string | null
  track_color: string | null
  completion_kind: 'code-task' | 'quiz' | 'view'
  join_type: 'and' | 'or'
}

interface EdgeRow {
  from_lesson_id: string
  to_lesson_id: string
}

// ---------------------------------------------------------------------------
// Course list (CourseList.stories.tsx)
// ---------------------------------------------------------------------------

interface CourseRow {
  id: string
  title: string
  description: string | null
  source: 'set' | 'imported'
  made_here: number
}

function finishedLessons(db: Database.Database, enrollmentId: string): Set<string> {
  const rows = db
    .prepare(`SELECT lesson_id FROM lesson_progress WHERE enrollment_id = ? AND completed_at IS NOT NULL`)
    .all(enrollmentId) as Array<{ lesson_id: string }>
  return new Set(rows.map((r) => r.lesson_id))
}

function countLessons(
  lessons: LessonRow[],
  track: string | null,
  done: Set<string>
): { totalLessons: number; completedLessons: number } {
  const toFinish = lessons.filter(
    (l) => l.optional !== 1 && (l.track_name == null || track == null || l.track_name === track)
  )
  return { totalLessons: toFinish.length, completedLessons: toFinish.filter((l) => done.has(l.id)).length }
}

/** Every course known to this app, with per-course lesson progress — never XP (grill decision #7). */
export function listCoursesForLearner(db: Database.Database): LearnerCourseSummary[] {
  const courses = db
    .prepare(`SELECT id, title, description, source, made_here FROM courses ORDER BY created_at ASC`)
    .all() as CourseRow[]

  return courses.map((course) => {
    const lessons = db.prepare(`SELECT * FROM lessons WHERE course_id = ?`).all(course.id) as LessonRow[]
    const enrollment = db
      .prepare(`SELECT id, current_track FROM course_enrollments WHERE course_id = ?`)
      .get(course.id) as { id: string; current_track: string | null } | undefined
    const done = enrollment == null ? new Set<string>() : finishedLessons(db, enrollment.id)
    const { totalLessons, completedLessons } = countLessons(lessons, enrollment?.current_track ?? null, done)

    return {
      id: course.id,
      title: course.title,
      description: course.description,
      source: course.made_here === 1 ? 'own' : course.source,
      totalLessons,
      completedLessons
    }
  })
}

/** Flips a course's `source` to 'set' — used only by M6-15's starter-course seed, see that module. */
export function setCourseSource(db: Database.Database, courseId: string, source: 'set' | 'imported'): void {
  db.prepare(`UPDATE courses SET source = ?, updated_at = ? WHERE id = ?`).run(source, Date.now(), courseId)
}

// ---------------------------------------------------------------------------
// Enrollment state (current track, real-project link, last-seen version)
// ---------------------------------------------------------------------------

export function getEnrollmentState(db: Database.Database, courseId: string): EnrollmentState {
  const enrollmentId = ensureEnrollment(db, courseId)
  const row = db
    .prepare(
      // A project that was removed from Shopfloor is not chosen any more.
      `SELECT current_track, last_seen_version_stamp,
              (SELECT id FROM projects WHERE id = real_project_id) AS real_project_id
       FROM course_enrollments WHERE id = ?`
    )
    .get(enrollmentId) as { current_track: string | null; real_project_id: string | null; last_seen_version_stamp: string | null }
  return {
    enrollmentId,
    currentTrack: row.current_track,
    realProjectId: row.real_project_id,
    lastSeenVersionStamp: row.last_seen_version_stamp
  }
}

/** The explicit track-choice action (grill decision #21) — never silently auto-assigned. */
export function chooseTrack(db: Database.Database, courseId: string, trackName: string): void {
  const enrollmentId = ensureEnrollment(db, courseId)
  db.prepare(`UPDATE course_enrollments SET current_track = ?, updated_at = ? WHERE id = ?`).run(
    trackName,
    Date.now(),
    enrollmentId
  )
}

/** Resolves the learner's own already-registered real project for a 'real-project'-mode course. */
export function getRealProjectForEnrollment(db: Database.Database, courseId: string): ExecutionProject | null {
  const state = getEnrollmentState(db, courseId)
  if (state.realProjectId == null) return null
  const row = db.prepare(`SELECT path FROM projects WHERE id = ?`).get(state.realProjectId) as
    | { path: string }
    | undefined
  if (!row) return null
  return { projectId: state.realProjectId, projectPath: row.path }
}

/** Sets which of the learner's own registered projects a 'real-project' course executes against. */
export function setRealProjectForEnrollment(db: Database.Database, courseId: string, projectId: string): void {
  const enrollmentId = ensureEnrollment(db, courseId)
  db.prepare(`UPDATE course_enrollments SET real_project_id = ?, updated_at = ? WHERE id = ?`).run(
    projectId,
    Date.now(),
    enrollmentId
  )
}

/** Marks a lesson complete for the learner's enrollment (view/quiz completion, or the last code-task stage passing). */
export function markLessonComplete(db: Database.Database, courseId: string, lessonId: string): void {
  const enrollmentId = ensureEnrollment(db, courseId)
  const now = Date.now()
  db.prepare(
    `INSERT INTO lesson_progress (id, enrollment_id, lesson_id, completed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(enrollment_id, lesson_id) DO UPDATE SET completed_at = excluded.completed_at, updated_at = excluded.updated_at`
  ).run(crypto.randomUUID(), enrollmentId, lessonId, now, now, now)
}

// ---------------------------------------------------------------------------
// Sidebar flattening (CoursePlayer.stories.tsx's "open question for the engineer")
// ---------------------------------------------------------------------------

function topoOrder(lessonIds: string[], edges: EdgeRow[]): string[] {
  const idSet = new Set(lessonIds)
  const indegree = new Map<string, number>(lessonIds.map((id) => [id, 0]))
  const adj = new Map<string, string[]>(lessonIds.map((id) => [id, []]))
  for (const edge of edges) {
    if (!idSet.has(edge.from_lesson_id) || !idSet.has(edge.to_lesson_id)) continue
    adj.get(edge.from_lesson_id)?.push(edge.to_lesson_id)
    indegree.set(edge.to_lesson_id, (indegree.get(edge.to_lesson_id) ?? 0) + 1)
  }

  const queue = lessonIds.filter((id) => indegree.get(id) === 0)
  const seen = new Set<string>()
  const order: string[] = []
  for (let id = queue.shift(); id != null; id = queue.shift()) {
    if (seen.has(id)) continue
    seen.add(id)
    order.push(id)
    for (const next of adj.get(id) ?? []) {
      indegree.set(next, (indegree.get(next) ?? 1) - 1)
      if ((indegree.get(next) ?? 0) <= 0 && !seen.has(next)) queue.push(next)
    }
  }
  // Fallback for a cycle or a lesson somehow disconnected from the walk —
  // should not occur for a well-formed unlock graph, but never drop a
  // lesson from the sidebar silently.
  for (const id of lessonIds) {
    if (!seen.has(id)) order.push(id)
  }
  return order
}

/**
 * Computes the learner's flattened, already-resolved sidebar for one
 * course — see this module's header comment for the algorithm.
 */
export function getPlayerSidebar(db: Database.Database, courseId: string): PlayerSidebar {
  const courseRow = db.prepare(`SELECT title FROM courses WHERE id = ?`).get(courseId) as
    | { title: string }
    | undefined
  if (!courseRow) throw new Error(`Course not found: ${courseId}`)

  const lessonRows = db.prepare(`SELECT * FROM lessons WHERE course_id = ?`).all(courseId) as LessonRow[]
  const lessonIds = lessonRows.map((l) => l.id)
  const lessonById = new Map(lessonRows.map((l) => [l.id, l]))

  const edgeRows =
    lessonIds.length === 0
      ? []
      : (db
          .prepare(
            `SELECT from_lesson_id, to_lesson_id FROM lesson_unlock_edges
             WHERE from_lesson_id IN (SELECT id FROM lessons WHERE course_id = ?)`
          )
          .all(courseId) as EdgeRow[])

  const incoming = new Map<string, string[]>()
  for (const edge of edgeRows) {
    const prereqs = incoming.get(edge.to_lesson_id)
    if (prereqs) prereqs.push(edge.from_lesson_id)
    else incoming.set(edge.to_lesson_id, [edge.from_lesson_id])
  }
  const outgoing = new Map<string, string[]>()
  for (const edge of edgeRows) {
    const nextIds = outgoing.get(edge.from_lesson_id)
    if (nextIds) nextIds.push(edge.to_lesson_id)
    else outgoing.set(edge.from_lesson_id, [edge.to_lesson_id])
  }

  const { enrollmentId, currentTrack } = getEnrollmentState(db, courseId)
  const doneSet = finishedLessons(db, enrollmentId)

  // Step 1: base status on the FULL (unfiltered) graph.
  function baseStatus(lesson: LessonRow): 'done' | 'available' | 'locked' {
    if (doneSet.has(lesson.id)) return 'done'
    const prereqs = incoming.get(lesson.id) ?? []
    if (prereqs.length === 0) return 'available'
    const satisfied =
      lesson.join_type === 'and' ? prereqs.every((id) => doneSet.has(id)) : prereqs.some((id) => doneSet.has(id))
    return satisfied ? 'available' : 'locked'
  }

  const statusById = new Map<string, 'done' | 'available' | 'locked'>()
  for (const lesson of lessonRows) statusById.set(lesson.id, baseStatus(lesson))

  const order = topoOrder(lessonIds, edgeRows)

  // The first 'available' lesson (in topological order) becomes 'current' —
  // the one thing the learner should do next.
  let currentLessonId: string | null = null
  for (const id of order) {
    if (statusById.get(id) === 'available') {
      currentLessonId = id
      break
    }
  }

  // Step 3: track-choice point — scan lessons already DONE, in topological
  // order, for the first one whose immediate next lessons are themselves
  // unlocked (not 'locked') and span 2+ distinct non-null tracks, with no
  // track chosen yet. A completed lesson is the actual branch point: its
  // children only become reachable once it's done, which is exactly the
  // moment the choice needs to be surfaced (checking the CURRENT lesson's
  // own outgoing edges instead would miss this, since by the time a child
  // is unlocked, "current" has already advanced onto one specific branch).
  let trackChoice: PlayerTrackChoice | null = null
  if (currentTrack == null) {
    for (const id of order) {
      if (statusById.get(id) !== 'done') continue
      const nextIds = outgoing.get(id) ?? []
      const candidateTracks = new Map<string, string | null>()
      for (const nextId of nextIds) {
        const next = lessonById.get(nextId)
        if (next?.track_name == null) continue
        if (statusById.get(nextId) === 'locked') continue
        candidateTracks.set(next.track_name, next.track_color)
      }
      if (candidateTracks.size >= 2) {
        trackChoice = {
          afterLessonId: id,
          tracks: [...candidateTracks.entries()].map(([name, color]) => ({ name, color }))
        }
        break
      }
    }
  }

  // Step 2: track filtering for display — applied AFTER status/current are
  // resolved against the full graph.
  const orderedLessons = order.flatMap((id) => lessonById.get(id) ?? [])
  const visible = orderedLessons.filter((lesson) => {
    if (doneSet.has(lesson.id)) return true // continuity: history stays visible even off-track
    if (lesson.track_name == null) return true
    if (currentTrack == null) return true // no choice made yet — show all immediate branches
    return lesson.track_name === currentTrack
  })

  const lessons: SidebarLessonEntry[] = visible.map((lesson) => {
    const status: SidebarLessonStatus =
      lesson.id === currentLessonId ? 'current' : (statusById.get(lesson.id) ?? 'locked')
    return {
      id: lesson.id,
      title: lesson.title,
      status,
      trackName: lesson.track_name,
      trackColor: lesson.track_color,
      completionKind: lesson.completion_kind
    }
  })

  const { totalLessons, completedLessons } = countLessons(lessonRows, currentTrack, doneSet)

  return {
    courseTitle: courseRow.title,
    lessons,
    trackChoice,
    currentTrack,
    totalLessons,
    completedLessons,
    courseComplete: totalLessons > 0 && completedLessons === totalLessons
  }
}

// ---------------------------------------------------------------------------
// Import with version-update-notice detection (M6-14's wiring of M6-04's
// reconciliation summary into a blocking modal) — a thin wrapper around
// `importCourseBundle` that additionally reports whether this import
// reconciled against an already-present course (a true re-import) rather
// than a brand-new course's first-ever import, without changing
// `course-bundle-service.ts`'s own return shape (see `CourseImportResult.isReimport`'s comment).
// ---------------------------------------------------------------------------

export function importCourseFromFileWithNotice(
  db: Database.Database,
  stagesRootDir: string,
  filePath: string
): CourseImportResult {
  const raw = readFileSync(filePath, 'utf8')
  const bundle = JSON.parse(raw) as CourseBundle
  const existedBefore = Boolean(
    db.prepare(`SELECT id FROM courses WHERE id = ?`).get(bundle.course.id)
  )
  const result = importCourseBundle(db, stagesRootDir, bundle)
  return { ...result, isReimport: existedBefore }
}
