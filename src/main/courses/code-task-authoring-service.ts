import { mkdirSync } from 'fs'
import { join } from 'path'
import type Database from 'better-sqlite3'

// ---------------------------------------------------------------------------
// M6-09 — the code-task authoring editor's storage layer: N ordered, gated
// stages per lesson (`code_task_stages`), each with a flat ordered hint list
// (`code_task_stage_hints`) and a real on-disk starting-files/acceptance-check
// pair the editor's two `FileTree.tsx` instances are rooted at directly (see
// `code-task-execution-service.ts`'s header comment for why the directory is
// split `starting/`/`check/` rather than one tree with a visibility flag —
// confirmed design per CodeTaskAuthoringEditor.stories.tsx's "Key decisions").
//
// `saveStages` is an upsert-by-id, NOT the full-replace-via-delete pattern
// `lesson-content-service.ts`'s `saveLessonBlocks` uses for blocks — a stage
// id is referenced by `code_task_stage_progress.stage_id` (ON DELETE CASCADE),
// so deleting and reinserting every stage on each save would silently wipe
// every learner's progress on stages that didn't actually change. Only a
// stage genuinely removed by the author is deleted; everything else is
// UPDATEd in place by its existing id.
// ---------------------------------------------------------------------------

export interface StageInput {
  /** Omitted for a newly-added stage; required to update an existing one. */
  id?: string
  testPath: string
  runCommand: string
  /** Flat, ordered markdown hint bodies — revealed progressively to the learner. */
  hints: string[]
}

export interface StageSummary {
  id: string
  stageOrder: number
  startingFilesRef: string | null
  testPath: string
  runCommand: string
  dryRunStatus: 'not_run' | 'running' | 'passed' | 'failed'
  hints: string[]
}

interface StageRow {
  id: string
  lesson_id: string
  stage_order: number
  starting_files_ref: string | null
  test_path: string
  run_command: string
  dry_run_status: string
}

interface HintRow {
  stage_id: string
  hint_order: number
  body: string
}

/** The two real on-disk directories a stage's authoring `FileTree.tsx` instances are rooted at. */
export interface StageDirs {
  stageDir: string
  startingDir: string
  checkDir: string
}

export function ensureStageDirs(stagesRootDir: string, lessonId: string, stageId: string): StageDirs {
  const stageDir = join(stagesRootDir, lessonId, stageId)
  const startingDir = join(stageDir, 'starting')
  const checkDir = join(stageDir, 'check')
  mkdirSync(startingDir, { recursive: true })
  mkdirSync(checkDir, { recursive: true })
  return { stageDir, startingDir, checkDir }
}

function rowsToSummary(stage: StageRow, hints: HintRow[]): StageSummary {
  return {
    id: stage.id,
    stageOrder: stage.stage_order,
    startingFilesRef: stage.starting_files_ref,
    testPath: stage.test_path,
    runCommand: stage.run_command,
    dryRunStatus: stage.dry_run_status as StageSummary['dryRunStatus'],
    hints: hints.filter((h) => h.stage_id === stage.id).sort((a, b) => a.hint_order - b.hint_order).map((h) => h.body)
  }
}

/** A lesson's code-task stages, in order, each with its flat hint list. */
export function listStages(db: Database.Database, lessonId: string): StageSummary[] {
  const stages = db
    .prepare(`SELECT * FROM code_task_stages WHERE lesson_id = ? ORDER BY stage_order ASC`)
    .all(lessonId) as StageRow[]
  if (stages.length === 0) return []
  const hints = db
    .prepare(
      `SELECT * FROM code_task_stage_hints WHERE stage_id IN (${stages.map(() => '?').join(', ')}) ORDER BY hint_order ASC`
    )
    .all(...stages.map((s) => s.id)) as HintRow[]
  return stages.map((s) => rowsToSummary(s, hints))
}

/**
 * Upsert-by-id save of a lesson's whole stage list (see this module's
 * header comment for why this is upsert, not full-replace). Edits to
 * `testPath`/`runCommand`/hints reset `dry_run_status` to `'not_run'` —
 * any edit invalidates a prior dry-run pass, since the check that passed is
 * no longer the check that's configured now.
 */
export function saveStages(
  db: Database.Database,
  lessonId: string,
  stagesRootDir: string,
  stages: StageInput[]
): StageSummary[] {
  const now = Date.now()
  const existingIds = new Set(
    (db.prepare(`SELECT id FROM code_task_stages WHERE lesson_id = ?`).all(lessonId) as Array<{ id: string }>).map(
      (r) => r.id
    )
  )
  const keepIds = new Set<string>()

  const save = db.transaction(() => {
    const insertHint = db.prepare(
      `INSERT INTO code_task_stage_hints (id, stage_id, hint_order, body, created_at) VALUES (?, ?, ?, ?, ?)`
    )

    stages.forEach((stage, index) => {
      const stageId = stage.id != null && existingIds.has(stage.id) ? stage.id : crypto.randomUUID()
      keepIds.add(stageId)
      const dirs = ensureStageDirs(stagesRootDir, lessonId, stageId)

      if (existingIds.has(stageId)) {
        db.prepare(
          `UPDATE code_task_stages
           SET stage_order = ?, test_path = ?, run_command = ?, dry_run_status = 'not_run', updated_at = ?
           WHERE id = ?`
        ).run(index, stage.testPath, stage.runCommand, now, stageId)
      } else {
        db.prepare(
          `INSERT INTO code_task_stages
             (id, lesson_id, stage_order, starting_files_ref, test_path, run_command, dry_run_status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'not_run', ?, ?)`
        ).run(stageId, lessonId, index, dirs.stageDir, stage.testPath, stage.runCommand, now, now)
      }

      db.prepare(`DELETE FROM code_task_stage_hints WHERE stage_id = ?`).run(stageId)
      stage.hints.forEach((body, hIndex) => insertHint.run(crypto.randomUUID(), stageId, hIndex, body, now))
    })

    for (const id of existingIds) {
      if (!keepIds.has(id)) {
        // Cascades clean up this stage's hints/progress rows automatically.
        db.prepare(`DELETE FROM code_task_stages WHERE id = ?`).run(id)
      }
    }
  })
  save()

  return listStages(db, lessonId)
}
