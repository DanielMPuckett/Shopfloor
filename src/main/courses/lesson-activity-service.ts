import type Database from 'better-sqlite3'

// ---------------------------------------------------------------------------
// M6-08 — the lesson-scoped activity feed. NOT the existing `agent_messages`
// table (per-project DB, keyed to a pipeline `run_id` — a concept a lesson
// doesn't have, since courses/lessons are GLOBAL-tier content). This is a
// new, parallel feed (`lesson_activity_entries`, GLOBAL_MIGRATIONS v10),
// same tier as `lessons` itself. See that migration's comment for why
// ordering alone (not a "pairs with" column) is enough to satisfy the
// refusal/redirect two-entry-in-order AC.
// ---------------------------------------------------------------------------

export type LessonActivityActor = 'learner' | 'tutor'
export type LessonActivityKind = 'ask' | 'action' | 'blocked'

export interface LessonActivityEntry {
  id: string
  lessonId: string
  actor: LessonActivityActor
  kind: LessonActivityKind
  content: string
  createdAt: number
}

interface EntryRow {
  id: string
  lesson_id: string
  actor: LessonActivityActor
  kind: LessonActivityKind
  content: string
  created_at: number
}

function rowToEntry(row: EntryRow): LessonActivityEntry {
  return {
    id: row.id,
    lessonId: row.lesson_id,
    actor: row.actor,
    kind: row.kind,
    content: row.content,
    createdAt: row.created_at
  }
}

/** Internal append — every public write in this module/tutor-agent-service.ts routes through this. */
export function appendLessonActivityEntry(
  db: Database.Database,
  lessonId: string,
  actor: LessonActivityActor,
  kind: LessonActivityKind,
  content: string
): LessonActivityEntry {
  const id = crypto.randomUUID()
  const createdAt = Date.now()
  db.prepare(
    `INSERT INTO lesson_activity_entries (id, lesson_id, actor, kind, content, created_at) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, lessonId, actor, kind, content, createdAt)
  return { id, lessonId, actor, kind, content, createdAt }
}

/** Records the learner's ask that may go on to trigger a tutor action — the
 *  one entry kind the reactive-only invariant requires to exist before any
 *  tutor entry can. */
export function recordLearnerAsk(db: Database.Database, lessonId: string, text: string): LessonActivityEntry {
  if (text.trim() === '') {
    throw new Error('A learner ask cannot be empty.')
  }
  return appendLessonActivityEntry(db, lessonId, 'learner', 'ask', text)
}

/** The full feed for one lesson, oldest first (chronological, matching the UI's display order). */
export function listLessonActivity(db: Database.Database, lessonId: string): LessonActivityEntry[] {
  const rows = db
    // Secondary `rowid` tiebreaker: two entries appended in the same
    // invokeTutorFileWrite call (the refusal + its redirect) can share the
    // same millisecond `created_at` — insertion order (rowid) is what
    // actually guarantees the AC's "in order" requirement.
    .prepare(`SELECT * FROM lesson_activity_entries WHERE lesson_id = ? ORDER BY created_at ASC, rowid ASC`)
    .all(lessonId) as EntryRow[]
  return rows.map(rowToEntry)
}
