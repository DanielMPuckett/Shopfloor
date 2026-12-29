import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'fs'
import { join } from 'path'
import type Database from 'better-sqlite3'
import type { CodeTaskFile, CodeTaskFiles } from '../../shared/ipc-types'
import { resolveScoped, writeFile } from '../files/file-service'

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
  /** A new stage may bring its own id, so that the editor can go on using it. */
  id?: string
  /** Left out, the one that `saveStageFiles` sets stays. */
  testPath?: string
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

/** Where a stage's files are on disk. */
export interface StageDirs {
  stageDir: string
  startingDir: string
  checkDir: string
  solutionDir: string
}

export function ensureStageDirs(stagesRootDir: string, lessonId: string, stageId: string): StageDirs {
  const stageDir = join(stagesRootDir, lessonId, stageId)
  const startingDir = join(stageDir, 'starting')
  const checkDir = join(stageDir, 'check')
  const solutionDir = join(stageDir, 'solution')
  mkdirSync(startingDir, { recursive: true })
  mkdirSync(checkDir, { recursive: true })
  mkdirSync(solutionDir, { recursive: true })
  return { stageDir, startingDir, checkDir, solutionDir }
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
 * header comment for why this is upsert, not full-replace). A new command
 * resets `dry_run_status` to `'not_run'`, since it isn't what was tested;
 * hints and the order of the stages don't. A command written here is allowed
 * to run; an unchanged one from an imported course stays as it was.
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
      const stageId = stage.id ?? crypto.randomUUID()
      keepIds.add(stageId)
      const dirs = ensureStageDirs(stagesRootDir, lessonId, stageId)

      if (existingIds.has(stageId)) {
        db.prepare(
          `UPDATE code_task_stages
           SET stage_order = ?, test_path = COALESCE(?, test_path),
               dry_run_status = CASE WHEN run_command = ? THEN dry_run_status ELSE 'not_run' END,
               command_allowed = CASE WHEN run_command = ? THEN command_allowed ELSE 1 END,
               run_command = ?, updated_at = ?
           WHERE id = ?`
        ).run(index, stage.testPath ?? null, stage.runCommand, stage.runCommand, stage.runCommand, now, stageId)
      } else {
        db.prepare(
          `INSERT INTO code_task_stages
             (id, lesson_id, stage_order, starting_files_ref, test_path, run_command, dry_run_status, command_allowed, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'not_run', 1, ?, ?)`
        ).run(stageId, lessonId, index, dirs.stageDir, stage.testPath ?? '', stage.runCommand, now, now)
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

// ---------------------------------------------------------------------------
// A stage's files
// ---------------------------------------------------------------------------

function readFilesIn(dir: string, prefix = ''): CodeTaskFile[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .sort((a, b) => a.localeCompare(b))
    .flatMap((name) => {
      const abs = join(dir, name)
      const path = `${prefix}${name}`
      return statSync(abs).isDirectory() ? readFilesIn(abs, `${path}/`) : [{ path, content: readFileSync(abs, 'utf8') }]
    })
}

/** The files in a stage's directory, which is `null` for a stage that never had any. */
export function readStageFiles(stageDir: string | null): CodeTaskFiles {
  const read = (kind: keyof CodeTaskFiles): CodeTaskFile[] => (stageDir == null ? [] : readFilesIn(join(stageDir, kind)))
  return { starting: read('starting'), check: read('check'), solution: read('solution') }
}

export function getStageFiles(db: Database.Database, stageId: string): CodeTaskFiles {
  const row = db.prepare(`SELECT starting_files_ref FROM code_task_stages WHERE id = ?`).get(stageId) as
    | { starting_files_ref: string | null }
    | undefined
  if (!row) throw new Error('This code task no longer exists.')
  return readStageFiles(row.starting_files_ref)
}

/** Replaces a stage's files. What was tested before is no longer what is there. */
export function saveStageFiles(db: Database.Database, stagesRootDir: string, stageId: string, files: CodeTaskFiles): void {
  const row = db.prepare(`SELECT lesson_id FROM code_task_stages WHERE id = ?`).get(stageId) as
    | { lesson_id: string }
    | undefined
  if (!row) throw new Error('This code task no longer exists.')
  const { stageDir } = ensureStageDirs(stagesRootDir, row.lesson_id, stageId)
  const kinds = ['starting', 'check', 'solution'] as const
  // Every path is checked before anything is removed.
  for (const kind of kinds) for (const file of files[kind]) resolveScoped(join(stageDir, kind), file.path)
  for (const kind of kinds) {
    rmSync(join(stageDir, kind), { recursive: true, force: true })
    mkdirSync(join(stageDir, kind), { recursive: true })
    for (const file of files[kind]) writeFile(join(stageDir, kind), file.path, file.content)
  }
  // The tutor may never write to the file that grades the lesson.
  db.prepare(
    `UPDATE code_task_stages SET starting_files_ref = ?, test_path = ?, dry_run_status = 'not_run', updated_at = ? WHERE id = ?`
  ).run(stageDir, files.check[0]?.path ?? '', Date.now(), stageId)
}
