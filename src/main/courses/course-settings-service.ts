import type Database from 'better-sqlite3'

// ---------------------------------------------------------------------------
// M6-11 — course-level settings panel storage: the sandbox-vs-real-project
// choice lives on `courses.sandbox_mode` already (Phase 1); this module adds
// the one piece Phase 1 didn't: `courses.track_definitions` (GLOBAL_MIGRATIONS
// v10), the author-managed named/colored track list M6-05's unlock-graph
// canvas can offer as options when assigning a lesson's track. See that
// migration's comment for why this is a plain JSON column, not a table —
// tracks have no identity of their own, only a name `lessons.track_name`
// already carries as free text.
// ---------------------------------------------------------------------------

export interface CourseTrackDefinition {
  name: string
  color: string
}

export function getTrackDefinitions(db: Database.Database, courseId: string): CourseTrackDefinition[] {
  const row = db.prepare(`SELECT track_definitions FROM courses WHERE id = ?`).get(courseId) as
    | { track_definitions: string }
    | undefined
  if (!row) return []
  try {
    const parsed = JSON.parse(row.track_definitions) as CourseTrackDefinition[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/** Full-replace write of a course's track list — same convention as every
 *  other author-managed list in this codebase (tutor rule sets, lesson blocks). */
export function saveTrackDefinitions(
  db: Database.Database,
  courseId: string,
  tracks: CourseTrackDefinition[]
): void {
  db.prepare(`UPDATE courses SET track_definitions = ?, updated_at = ? WHERE id = ?`).run(
    JSON.stringify(tracks),
    Date.now(),
    courseId
  )
}
