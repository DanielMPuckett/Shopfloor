import type Database from 'better-sqlite3'
import { writeFileSync, readFileSync } from 'fs'
import { join } from 'path'
import type { CodeTaskFiles } from '../../shared/ipc-types'
import { resolveScoped } from '../files/file-service'
import { readStageFiles, saveStageFiles } from './code-task-authoring-service'
import {
  createTutorRuleSet,
  getTutorRuleSet,
  type TutorRuleInput
} from './tutor-rules-service'
import {
  listLessonBlocks,
  saveLessonBlocks,
  type LessonBlockInput,
  type BlockKind,
  type QuestionType
} from './lesson-content-service'

// ---------------------------------------------------------------------------
// Course import/export + version-update reconciliation (M6-04). Serializes a
// whole course (lessons, unlock edges, code-task stages/hints, content
// blocks/quizzes, and both referenced tutor-rule sets) to ONE self-contained
// JSON bundle file with no external references — same spirit as
// `src/main/game/library-service.ts`'s self-contained item copying, applied
// here to a course instead of a single library item.
//
// "Self-contained" specifically means: every opaque TEXT reference this
// schema carries (`default_tutor_rules_ref`/`tutor_rules_ref`)
// is resolved to its actual content and embedded in the bundle at export
// time, not left as a dangling id that would require the importing database
// to already have a matching row. The same goes for `starting_files_ref`, a
// folder on this computer: the bundle has the files that are in it.
//
// Reconciliation (grill decision #27): re-importing over an existing course
// (same `courses.id`, different `version_stamp`) keeps progress by matching
// lesson IDs — for a lesson id present in both old and new, the row is
// UPDATED in place (never deleted+reinserted), so `lesson_progress`'s
// `ON DELETE CASCADE` from `lessons` never fires for it and the learner's
// completion record survives untouched. A lesson id no longer present is
// DELETEd outright (cascades clean up its progress/edges/stages/blocks
// automatically — this module's job is only to decide which lesson rows get
// replaced vs. deleted vs. inserted, not to manually preserve progress rows).
// ---------------------------------------------------------------------------

export const BUNDLE_FORMAT_VERSION = 1

interface BundleHint {
  order: number
  body: string
}

interface BundleStage {
  id: string
  stageOrder: number
  files: CodeTaskFiles
  testPath: string
  runCommand: string
  dryRunStatus: string
  hints: BundleHint[]
}

interface BundleQuestion {
  questionType: QuestionType
  prompt: string
  options: Array<{ id: string; text: string }> | null
  correctOptionId: string | null
  expectedAnswer: string | null
}

interface BundleBlock {
  blockOrder: number
  kind: BlockKind
  textBody: string | null
  codeTaskLessonId: string | null
  questions: BundleQuestion[] | null
}

interface BundleLesson {
  id: string
  title: string
  body: string | null
  optional: boolean
  trackName: string | null
  trackColor: string | null
  completionKind: string
  joinType: string
  /** Inline tutor rules for this lesson's own override, or `null` if it inherits the course default. */
  tutorRules: TutorRuleInput[] | null
  layoutX: number | null
  layoutY: number | null
  stages: BundleStage[]
  blocks: BundleBlock[]
}

export interface CourseBundle {
  formatVersion: typeof BUNDLE_FORMAT_VERSION
  versionStamp: string
  course: {
    id: string
    title: string
    description: string | null
    sandboxMode: string
  }
  /** Inline course-level default tutor rules, or `null` if none are set. */
  defaultTutorRules: TutorRuleInput[] | null
  lessons: BundleLesson[]
  edges: Array<{ fromLessonId: string; toLessonId: string }>
}

export interface ReconciliationSummary {
  droppedLessonTitles: string[]
  addedLessonCount: number
}

export interface CourseImportResult {
  courseId: string
  reconciliation: ReconciliationSummary
  // M6-14, additive — see `course-player-service.ts`'s `importCourseFromFileWithNotice`,
  // the only writer of this field; `importCourseBundle`/`importCourseFromFile`
  // in this module never set it.
  isReimport?: boolean
}

// ---------------------------------------------------------------------------
// Row shapes (local — not exported; callers get the bundle/result types above).
// ---------------------------------------------------------------------------

interface CourseRow {
  id: string
  title: string
  description: string | null
  version_stamp: string
  sandbox_mode: string
  default_tutor_rules_ref: string | null
  source: 'set' | 'imported'
  made_here: number
  created_at: number
  updated_at: number
}

interface LessonRow {
  id: string
  course_id: string
  title: string
  body: string | null
  optional: number
  track_name: string | null
  track_color: string | null
  completion_kind: string
  join_type: string
  tutor_rules_ref: string | null
  layout_x: number | null
  layout_y: number | null
}

interface StageRow {
  id: string
  lesson_id: string
  stage_order: number
  starting_files_ref: string | null
  test_path: string
  run_command: string
  dry_run_status: string
  command_allowed: number
}

interface HintRow {
  stage_id: string
  hint_order: number
  body: string
}

export interface CourseSummary {
  id: string
  title: string
  description: string | null
  sandboxMode: string
  defaultTutorRulesRef: string | null
  source: 'set' | 'imported' | 'own'
}

/** A course's own row (no lessons/edges) — e.g. for the builder shell's settings/tutor-rules tabs. */
export function getCourseSummary(db: Database.Database, courseId: string): CourseSummary | undefined {
  const row = db.prepare(`SELECT * FROM courses WHERE id = ?`).get(courseId) as CourseRow | undefined
  if (!row) return undefined
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    sandboxMode: row.sandbox_mode,
    defaultTutorRulesRef: row.default_tutor_rules_ref,
    source: row.made_here === 1 ? 'own' : row.source
  }
}

/** Sets (full-replace, no merge) which tutor rule set id a course's default points at. */
export function setCourseDefaultTutorRulesRef(db: Database.Database, courseId: string, ruleSetId: string): void {
  db.prepare(`UPDATE courses SET default_tutor_rules_ref = ?, updated_at = ? WHERE id = ?`).run(
    ruleSetId,
    Date.now(),
    courseId
  )
}

function newVersionStamp(): string {
  // Opaque, system-generated identity (grill decision #26) — never an
  // author-set number. A timestamp + random suffix is enough to guarantee
  // monotonically-distinguishable stamps even for two exports in the same
  // millisecond; nothing ever parses this string back into a date.
  return `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`
}

/** Serializes a course to a self-contained bundle object, stamping a new `version_stamp` on the course row. */
export function exportCourse(db: Database.Database, courseId: string): CourseBundle {
  const courseRow = db.prepare(`SELECT * FROM courses WHERE id = ?`).get(courseId) as
    | CourseRow
    | undefined
  if (!courseRow) throw new Error(`Course not found: ${courseId}`)

  const versionStamp = newVersionStamp()
  db.prepare(`UPDATE courses SET version_stamp = ?, updated_at = ? WHERE id = ?`).run(
    versionStamp,
    Date.now(),
    courseId
  )

  const lessonRows = db
    .prepare(`SELECT * FROM lessons WHERE course_id = ?`)
    .all(courseId) as LessonRow[]

  const edgeRows =
    lessonRows.length === 0
      ? []
      : (db
          .prepare(
            `SELECT from_lesson_id, to_lesson_id FROM lesson_unlock_edges
             WHERE from_lesson_id IN (SELECT id FROM lessons WHERE course_id = ?)`
          )
          .all(courseId) as Array<{ from_lesson_id: string; to_lesson_id: string }>)

  const lessons: BundleLesson[] = lessonRows.map((lessonRow) => {
    const stageRows = db
      .prepare(`SELECT * FROM code_task_stages WHERE lesson_id = ? ORDER BY stage_order ASC`)
      .all(lessonRow.id) as StageRow[]

    const stages: BundleStage[] = stageRows.map((stageRow) => {
      const hintRows = db
        .prepare(`SELECT * FROM code_task_stage_hints WHERE stage_id = ? ORDER BY hint_order ASC`)
        .all(stageRow.id) as HintRow[]
      return {
        id: stageRow.id,
        stageOrder: stageRow.stage_order,
        files: readStageFiles(stageRow.starting_files_ref),
        testPath: stageRow.test_path,
        runCommand: stageRow.run_command,
        dryRunStatus: stageRow.dry_run_status,
        hints: hintRows.map((h) => ({ order: h.hint_order, body: h.body }))
      }
    })

    const blocks: BundleBlock[] = listLessonBlocks(db, lessonRow.id).map((block, index) => ({
      blockOrder: index,
      kind: block.kind,
      textBody: block.textBody ?? null,
      codeTaskLessonId: block.codeTaskLessonId ?? null,
      questions:
        block.questions != null
          ? block.questions.map((q) => ({
              questionType: q.questionType,
              prompt: q.prompt,
              options: q.options ?? null,
              correctOptionId: q.correctOptionId ?? null,
              expectedAnswer: q.expectedAnswer ?? null
            }))
          : null
    }))

    return {
      id: lessonRow.id,
      title: lessonRow.title,
      body: lessonRow.body,
      optional: lessonRow.optional === 1,
      trackName: lessonRow.track_name,
      trackColor: lessonRow.track_color,
      completionKind: lessonRow.completion_kind,
      joinType: lessonRow.join_type,
      tutorRules: lessonRow.tutor_rules_ref != null ? (getTutorRuleSet(db, lessonRow.tutor_rules_ref) ?? []) : null,
      layoutX: lessonRow.layout_x,
      layoutY: lessonRow.layout_y,
      stages,
      blocks
    }
  })

  return {
    formatVersion: BUNDLE_FORMAT_VERSION,
    versionStamp,
    course: {
      id: courseRow.id,
      title: courseRow.title,
      description: courseRow.description,
      sandboxMode: courseRow.sandbox_mode
    },
    defaultTutorRules:
      courseRow.default_tutor_rules_ref != null
        ? (getTutorRuleSet(db, courseRow.default_tutor_rules_ref) ?? [])
        : null,
    lessons,
    edges: edgeRows.map((r) => ({ fromLessonId: r.from_lesson_id, toLessonId: r.to_lesson_id }))
  }
}

/** Writes `exportCourse`'s bundle to one file on disk. Returns the new version stamp. */
export function exportCourseToFile(db: Database.Database, courseId: string, filePath: string): string {
  const bundle = exportCourse(db, courseId)
  writeFileSync(filePath, JSON.stringify(bundle, null, 2), 'utf8')
  return bundle.versionStamp
}

/**
 * Applies a parsed bundle to the database: inserts a brand-new course, or
 * reconciles against an existing one with the same `course.id` by lesson ID
 * (see this module's header comment). Returns the reconciliation summary —
 * empty (`droppedLessonTitles: []`) for a brand-new course.
 */
export function importCourseBundle(db: Database.Database, stagesRootDir: string, bundle: CourseBundle): CourseImportResult {
  return applyBundle(db, stagesRootDir, bundle, false)
}

/**
 * Puts a course that comes with Shopfloor in place, or brings it up to date. It is ours, so its
 * commands run without asking. What the learner finished stays finished.
 */
export function installBuiltInCourse(db: Database.Database, stagesRootDir: string, bundle: CourseBundle): void {
  const now = db.prepare(`SELECT version_stamp, source FROM courses WHERE id = ?`).get(bundle.course.id) as
    | Pick<CourseRow, 'version_stamp' | 'source'>
    | undefined
  if (now?.source === 'set' && now.version_stamp === bundle.versionStamp) return
  applyBundle(db, stagesRootDir, bundle, true)
}

function applyBundle(
  db: Database.Database,
  stagesRootDir: string,
  bundle: CourseBundle,
  builtIn: boolean
): CourseImportResult {
  if (bundle.formatVersion !== BUNDLE_FORMAT_VERSION) {
    throw new Error(`Unsupported course bundle format version: ${bundle.formatVersion}`)
  }
  checkIds(bundle)
  checkFiles(bundle, stagesRootDir)

  const result = db.transaction((): CourseImportResult => {
    const now = Date.now()
    const existingCourse = db.prepare(`SELECT source, sandbox_mode FROM courses WHERE id = ?`).get(bundle.course.id) as
      | Pick<CourseRow, 'source' | 'sandbox_mode'>
      | undefined
    // Its commands run without asking, so nothing from a file may end up in one.
    if (existingCourse?.source === 'set' && !builtIn) throw new Error('it would replace a course that comes with Shopfloor.')

    // Materialize this import's tutor rule sets as fresh rows — self-
    // contained bundles carry rule CONTENT, not a ref id the importing DB
    // might not have, so new ids are always minted here rather than reusing
    // whatever ref happened to be in the bundle's source DB.
    const defaultTutorRulesRef =
      bundle.defaultTutorRules != null ? createTutorRuleSet(db, bundle.defaultTutorRules) : null

    let droppedLessonTitles: string[] = []
    let addedLessonCount = bundle.lessons.length

    if (!existingCourse) {
      db.prepare(
        `INSERT INTO courses (id, title, description, version_stamp, sandbox_mode, default_tutor_rules_ref, created_at, updated_at)
         VALUES (@id, @title, @description, @version_stamp, @sandbox_mode, @default_tutor_rules_ref, @created_at, @updated_at)`
      ).run({
        id: bundle.course.id,
        title: bundle.course.title,
        description: bundle.course.description,
        version_stamp: bundle.versionStamp,
        sandbox_mode: bundle.course.sandboxMode,
        default_tutor_rules_ref: defaultTutorRulesRef,
        created_at: now,
        updated_at: now
      })
      for (const lesson of bundle.lessons) {
        insertLesson(db, bundle.course.id, lesson)
      }
      replaceEdges(db, bundle.course.id, bundle.edges)
    } else {
      const existingLessonIds = new Set(
        (db.prepare(`SELECT id FROM lessons WHERE course_id = ?`).all(bundle.course.id) as Array<{ id: string }>).map(
          (r) => r.id
        )
      )
      const newLessonIds = new Set(bundle.lessons.map((l) => l.id))

      const droppedIds = [...existingLessonIds].filter((id) => !newLessonIds.has(id))
      const addedIds = [...newLessonIds].filter((id) => !existingLessonIds.has(id))
      addedLessonCount = addedIds.length

      // Read dropped lessons' titles BEFORE deleting their rows (handoff AC).
      if (droppedIds.length > 0) {
        const placeholders = droppedIds.map(() => '?').join(', ')
        const rows = db
          .prepare(`SELECT title FROM lessons WHERE id IN (${placeholders})`)
          .all(...droppedIds) as Array<{ title: string }>
        droppedLessonTitles = rows.map((r) => r.title)

        for (const id of droppedIds) {
          // Cascades clean up its progress/edges/stages/blocks automatically.
          db.prepare(`DELETE FROM lessons WHERE id = ?`).run(id)
        }
      }

      for (const lesson of bundle.lessons) {
        if (existingLessonIds.has(lesson.id)) {
          updateLesson(db, lesson, existingCourse.sandbox_mode === bundle.course.sandboxMode)
        } else {
          insertLesson(db, bundle.course.id, lesson)
        }
      }

      replaceEdges(db, bundle.course.id, bundle.edges)

      db.prepare(
        `UPDATE courses SET title = ?, description = ?, version_stamp = ?, sandbox_mode = ?, default_tutor_rules_ref = ?, updated_at = ? WHERE id = ?`
      ).run(
        bundle.course.title,
        bundle.course.description,
        bundle.versionStamp,
        bundle.course.sandboxMode,
        defaultTutorRulesRef,
        now,
        bundle.course.id
      )
    }

    if (builtIn) {
      // Before the other courses in Learn, because a new person starts with it.
      db.prepare(`UPDATE courses SET source = 'set', made_here = 0, created_at = 0 WHERE id = ?`).run(bundle.course.id)
      db.prepare(
        `UPDATE code_task_stages SET command_allowed = 1 WHERE lesson_id IN (SELECT id FROM lessons WHERE course_id = ?)`
      ).run(bundle.course.id)
    }

    // Last, because files stay when the rows above are refused and rolled back.
    for (const { stages } of bundle.lessons) {
      for (const { id, files, dryRunStatus } of stages) {
        saveStageFiles(db, stagesRootDir, id, files)
        db.prepare(`UPDATE code_task_stages SET dry_run_status = ? WHERE id = ?`).run(dryRunStatus, id)
      }
    }

    return {
      courseId: bundle.course.id,
      reconciliation: { droppedLessonTitles, addedLessonCount }
    }
  })()

  return result
}

/** Reads a bundle file from disk and applies it. See `importCourseBundle`. */
export function importCourseFromFile(db: Database.Database, stagesRootDir: string, filePath: string): CourseImportResult {
  const raw = readFileSync(filePath, 'utf8')
  const bundle = JSON.parse(raw) as CourseBundle
  return importCourseBundle(db, stagesRootDir, bundle)
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Ids become names of folders that are written to and deleted, so a path in one is refused. */
function checkIds({ course, lessons }: CourseBundle): void {
  const ids: unknown[] = [course.id, ...lessons.flatMap((l) => [l.id, ...l.stages.map((s) => s.id)])]
  if (!ids.every((id) => typeof id === 'string' && /^[\w-]{1,100}$/.test(id))) {
    throw new Error('it has an id that is not valid.')
  }
}

/** Every file has to be text, inside the folder of its stage. */
function checkFiles({ lessons }: CourseBundle, stagesRootDir: string): void {
  for (const { id: lessonId, stages } of lessons) {
    for (const { id, files } of stages) {
      for (const kind of ['starting', 'check', 'solution'] as const) {
        const list: unknown = (files as CodeTaskFiles | undefined)?.[kind]
        if (!Array.isArray(list)) throw new Error('the files of a code task are missing.')
        for (const { path, content } of list as Array<{ path: unknown; content: unknown }>) {
          if (typeof path !== 'string' || typeof content !== 'string') throw new Error('it has a file that is not valid.')
          resolveScoped(join(stagesRootDir, lessonId, id, kind), path)
        }
      }
    }
  }
}

/** What a command runs besides itself. The solution never runs when the course is taken. */
const sameFiles = (a: CodeTaskFiles, b: CodeTaskFiles): boolean =>
  JSON.stringify([a.starting, a.check]) === JSON.stringify([b.starting, b.check])

function lessonTutorRulesRef(db: Database.Database, lesson: BundleLesson): string | null {
  return lesson.tutorRules != null ? createTutorRuleSet(db, lesson.tutorRules) : null
}

function insertLesson(db: Database.Database, courseId: string, lesson: BundleLesson): void {
  const now = Date.now()
  db.prepare(
    `INSERT INTO lessons
       (id, course_id, title, body, optional, track_name, track_color, completion_kind, join_type, tutor_rules_ref, layout_x, layout_y, created_at, updated_at)
     VALUES (@id, @course_id, @title, @body, @optional, @track_name, @track_color, @completion_kind, @join_type, @tutor_rules_ref, @layout_x, @layout_y, @created_at, @updated_at)`
  ).run({
    id: lesson.id,
    course_id: courseId,
    title: lesson.title,
    body: lesson.body,
    optional: lesson.optional ? 1 : 0,
    track_name: lesson.trackName,
    track_color: lesson.trackColor,
    completion_kind: lesson.completionKind,
    join_type: lesson.joinType,
    tutor_rules_ref: lessonTutorRulesRef(db, lesson),
    layout_x: lesson.layoutX,
    layout_y: lesson.layoutY,
    created_at: now,
    updated_at: now
  })
  writeLessonStagesAndBlocks(db, lesson, [], false)
}

/**
 * UPDATEs an existing lesson row in place — never delete+reinsert — so this
 * lesson's `lesson_progress`/`code_task_stage_progress` rows are never
 * touched by the cascade that only fires on an actual row DELETE.
 * `samePlace`: the course's commands still run where they did before.
 */
function updateLesson(db: Database.Database, lesson: BundleLesson, samePlace: boolean): void {
  db.prepare(
    `UPDATE lessons SET
       title = @title, body = @body, optional = @optional, track_name = @track_name,
       track_color = @track_color, completion_kind = @completion_kind, join_type = @join_type,
       tutor_rules_ref = @tutor_rules_ref, layout_x = @layout_x, layout_y = @layout_y, updated_at = @updated_at
     WHERE id = @id`
  ).run({
    id: lesson.id,
    title: lesson.title,
    body: lesson.body,
    optional: lesson.optional ? 1 : 0,
    track_name: lesson.trackName,
    track_color: lesson.trackColor,
    completion_kind: lesson.completionKind,
    join_type: lesson.joinType,
    tutor_rules_ref: lessonTutorRulesRef(db, lesson),
    layout_x: lesson.layoutX,
    layout_y: lesson.layoutY,
    updated_at: Date.now()
  })

  // Known, intentional simplification (documented in the implementation
  // summary): stage/hint/block/quiz rows for a kept lesson are fully
  // replaced rather than reconciled by their own id. M6-04's AC only
  // requires lesson-level progress (`lesson_progress`) to survive a
  // re-import by lesson id — it says nothing about `code_task_stage_progress`
  // surviving by stage id across a version update, so a full replace here
  // (which, via ON DELETE CASCADE from the old stage rows, does clear any
  // existing stage-level progress for this lesson) does not violate the
  // ticket's AC. Flagged as a gap a later phase may want to revisit if
  // stage-level progress across versions turns out to matter.
  const before = db.prepare(`SELECT * FROM code_task_stages WHERE lesson_id = ?`).all(lesson.id) as StageRow[]
  db.prepare(`DELETE FROM code_task_stages WHERE lesson_id = ?`).run(lesson.id)
  db.prepare(`DELETE FROM lesson_content_blocks WHERE lesson_id = ?`).run(lesson.id)
  writeLessonStagesAndBlocks(db, lesson, before, samePlace)
}

/** `before` holds the lesson's stages from before this import. */
function writeLessonStagesAndBlocks(
  db: Database.Database,
  lesson: BundleLesson,
  before: StageRow[],
  samePlace: boolean
): void {
  const now = Date.now()
  const insertStage = db.prepare(
    `INSERT INTO code_task_stages (id, lesson_id, stage_order, starting_files_ref, test_path, run_command, dry_run_status, command_allowed, created_at, updated_at)
     VALUES (@id, @lesson_id, @stage_order, @starting_files_ref, @test_path, @run_command, @dry_run_status, @command_allowed, @created_at, @updated_at)`
  )
  const insertHint = db.prepare(
    `INSERT INTO code_task_stage_hints (id, stage_id, hint_order, body, created_at)
     VALUES (?, ?, ?, ?, ?)`
  )

  for (const stage of lesson.stages) {
    const old = before.find((s) => s.id === stage.id)
    const sameCommand =
      old?.run_command === stage.runCommand && sameFiles(readStageFiles(old.starting_files_ref), stage.files)
    insertStage.run({
      id: stage.id,
      lesson_id: lesson.id,
      stage_order: stage.stageOrder,
      // `saveStageFiles` sets it, with the files.
      starting_files_ref: null,
      test_path: stage.testPath,
      run_command: stage.runCommand,
      dry_run_status: stage.dryRunStatus,
      command_allowed: sameCommand && samePlace ? old.command_allowed : 0,
      created_at: now,
      updated_at: now
    })
    for (const hint of stage.hints) {
      insertHint.run(crypto.randomUUID(), stage.id, hint.order, hint.body, now)
    }
  }

  const blockInputs: LessonBlockInput[] = lesson.blocks
    .slice()
    .sort((a, b) => a.blockOrder - b.blockOrder)
    .map((block) => ({
      kind: block.kind,
      textBody: block.textBody ?? undefined,
      codeTaskLessonId: block.codeTaskLessonId ?? undefined,
      questions:
        block.questions?.map((q) => ({
          questionType: q.questionType,
          prompt: q.prompt,
          options: q.options ?? undefined,
          correctOptionId: q.correctOptionId ?? undefined,
          expectedAnswer: q.expectedAnswer ?? undefined
        })) ?? undefined
    }))
  if (blockInputs.length > 0) saveLessonBlocks(db, lesson.id, blockInputs)
}

function replaceEdges(
  db: Database.Database,
  courseId: string,
  edges: Array<{ fromLessonId: string; toLessonId: string }>
): void {
  db.prepare(
    `DELETE FROM lesson_unlock_edges WHERE from_lesson_id IN (SELECT id FROM lessons WHERE course_id = ?)`
  ).run(courseId)
  const insertEdge = db.prepare(
    `INSERT INTO lesson_unlock_edges (id, from_lesson_id, to_lesson_id, created_at) VALUES (?, ?, ?, ?)`
  )
  const now = Date.now()
  for (const edge of edges) {
    insertEdge.run(crypto.randomUUID(), edge.fromLessonId, edge.toLessonId, now)
  }
}
