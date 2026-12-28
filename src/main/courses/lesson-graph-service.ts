import type Database from 'better-sqlite3'

// ---------------------------------------------------------------------------
// Lesson-unlock graph persistence (M6-05) — reads/writes the Phase 1 schema
// (`lessons` + `lesson_unlock_edges`, GLOBAL_MIGRATIONS v5,
// src/main/db/database.ts) on behalf of the course-builder canvas
// (LessonUnlockGraph.stories.tsx). No new tables — M6-01 already modeled
// every field this canvas needs directly on `lessons`
// (optional/track_name/track_color/completion_kind/join_type/layout_x/
// layout_y) and on `lesson_unlock_edges`.
//
// `saveLessonGraph` is upsert-only by design: it creates/updates every node
// given to it and replaces the course's edge set wholesale, but never
// deletes a lesson row that's simply absent from the given node list. An
// author removing a node from the canvas is a deliberate, separate action
// (`deleteLessonNode` below) — a single "save the graph" call silently mass-
// deleting lessons (and, via cascade, any learner progress already recorded
// against them) would be a much more destructive side effect than "save my
// edits" implies. This mirrors the house convention of keeping a delete
// explicit rather than inferring it from a diff (see M6-04's reconciliation,
// which also only ever deletes a lesson on an explicit "no longer present in
// the new course version" determination, not as a side effect of an
// unrelated save).
// ---------------------------------------------------------------------------

export type JoinType = 'and' | 'or'
export type CompletionKind = 'code-task' | 'quiz' | 'view'

export interface LessonGraphNode {
  id: string
  title: string
  optional: boolean
  trackName: string | null
  trackColor: string | null
  completionKind: CompletionKind
  joinType: JoinType
  tutorRulesRef: string | null
  layoutX: number | null
  layoutY: number | null
}

export interface LessonGraphEdge {
  fromLessonId: string
  toLessonId: string
}

export interface LessonGraph {
  nodes: LessonGraphNode[]
  edges: LessonGraphEdge[]
}

interface LessonRow {
  id: string
  course_id: string
  title: string
  body: string | null
  optional: number
  track_name: string | null
  track_color: string | null
  completion_kind: CompletionKind
  join_type: JoinType
  tutor_rules_ref: string | null
  layout_x: number | null
  layout_y: number | null
  created_at: number
  updated_at: number
}

function rowToNode(row: LessonRow): LessonGraphNode {
  return {
    id: row.id,
    title: row.title,
    optional: row.optional === 1,
    trackName: row.track_name,
    trackColor: row.track_color,
    completionKind: row.completion_kind,
    joinType: row.join_type,
    tutorRulesRef: row.tutor_rules_ref,
    layoutX: row.layout_x,
    layoutY: row.layout_y
  }
}

/** The full unlock graph (nodes + edges) for a course, as the canvas needs it. */
export function getLessonGraph(db: Database.Database, courseId: string): LessonGraph {
  const lessonRows = db
    .prepare(`SELECT * FROM lessons WHERE course_id = ?`)
    .all(courseId) as LessonRow[]
  const nodes = lessonRows.map(rowToNode)

  const lessonIds = new Set(nodes.map((n) => n.id))
  const edgeRows =
    lessonIds.size === 0
      ? []
      : (db
          .prepare(
            `SELECT from_lesson_id, to_lesson_id FROM lesson_unlock_edges
             WHERE from_lesson_id IN (SELECT id FROM lessons WHERE course_id = ?)`
          )
          .all(courseId) as Array<{ from_lesson_id: string; to_lesson_id: string }>)

  const edges = edgeRows.map((r) => ({ fromLessonId: r.from_lesson_id, toLessonId: r.to_lesson_id }))
  return { nodes, edges }
}

/**
 * Upserts every given node (inserting new lesson rows, updating existing
 * ones by id) and replaces the course's entire edge set with the given
 * edges. Does NOT delete a lesson whose id is simply missing from `nodes` —
 * see this module's header comment.
 */
export function saveLessonGraph(
  db: Database.Database,
  courseId: string,
  nodes: LessonGraphNode[],
  edges: LessonGraphEdge[]
): void {
  const save = db.transaction(() => {
    const now = Date.now()
    for (const node of nodes) {
      const existing = db.prepare(`SELECT id FROM lessons WHERE id = ?`).get(node.id) as
        | { id: string }
        | undefined

      if (existing) {
        db.prepare(
          `UPDATE lessons SET
             title = @title,
             optional = @optional,
             track_name = @track_name,
             track_color = @track_color,
             completion_kind = @completion_kind,
             join_type = @join_type,
             tutor_rules_ref = @tutor_rules_ref,
             layout_x = @layout_x,
             layout_y = @layout_y,
             updated_at = @updated_at
           WHERE id = @id`
        ).run({
          id: node.id,
          title: node.title,
          optional: node.optional ? 1 : 0,
          track_name: node.trackName,
          track_color: node.trackColor,
          completion_kind: node.completionKind,
          join_type: node.joinType,
          tutor_rules_ref: node.tutorRulesRef,
          layout_x: node.layoutX,
          layout_y: node.layoutY,
          updated_at: now
        })
      } else {
        db.prepare(
          `INSERT INTO lessons
             (id, course_id, title, body, optional, track_name, track_color,
              completion_kind, join_type, tutor_rules_ref, layout_x, layout_y,
              created_at, updated_at)
           VALUES
             (@id, @course_id, @title, NULL, @optional, @track_name, @track_color,
              @completion_kind, @join_type, @tutor_rules_ref, @layout_x, @layout_y,
              @created_at, @updated_at)`
        ).run({
          id: node.id,
          course_id: courseId,
          title: node.title,
          optional: node.optional ? 1 : 0,
          track_name: node.trackName,
          track_color: node.trackColor,
          completion_kind: node.completionKind,
          join_type: node.joinType,
          tutor_rules_ref: node.tutorRulesRef,
          layout_x: node.layoutX,
          layout_y: node.layoutY,
          created_at: now,
          updated_at: now
        })
      }
    }

    // Replace the course's edge set wholesale — edges carry no learner state
    // of their own, so this is safe to do unconditionally (unlike lesson
    // rows, which may own cascading progress).
    db.prepare(
      `DELETE FROM lesson_unlock_edges WHERE from_lesson_id IN (SELECT id FROM lessons WHERE course_id = ?)`
    ).run(courseId)

    const insertEdge = db.prepare(
      `INSERT INTO lesson_unlock_edges (id, from_lesson_id, to_lesson_id, created_at)
       VALUES (?, ?, ?, ?)`
    )
    for (const edge of edges) {
      insertEdge.run(crypto.randomUUID(), edge.fromLessonId, edge.toLessonId, now)
    }
  })
  save()
}

/**
 * Explicitly removes one lesson node from the graph — cascades (via the
 * schema's own ON DELETE CASCADE) to its unlock edges, code-task
 * stages/hints, content blocks, and any learner progress recorded against
 * it. Separate from `saveLessonGraph` on purpose — see this module's header
 * comment.
 */
export function deleteLessonNode(db: Database.Database, lessonId: string): void {
  db.prepare(`DELETE FROM lessons WHERE id = ?`).run(lessonId)
}
