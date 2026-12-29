import { execFile } from 'child_process'
import { promisify } from 'util'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'fs'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { parse } from 'yaml'
import type { PipelineData } from '../../shared/pipeline-types'
import { withGraph } from '../../shared/pipeline-graph'
import { runCheckInWorktree, type ExecutionFile, type CheckRunResult } from '../worktree/check-runner'

import { readStageFiles } from './code-task-authoring-service'
import { NOT_ALLOWED } from './course-commands'

export type { ExecutionFile, CheckRunResult } from '../worktree/check-runner'

const execFileAsync = promisify(execFile)

// ---------------------------------------------------------------------------
// M6-09/M6-10/M6-11 — real worktree-based code-task execution. The shared
// "run a command for real inside a disposable worktree" primitive itself
// lives in `../worktree/check-runner.ts` (see that file's header comment for
// why it's placed there, next to `createWorktree`, rather than here); this
// module is the course-domain layer on top of it: resolving which project a
// course's code tasks execute against (M6-11), reading a stage's on-disk
// starting/check files (M6-09), grading a stage and recording the result
// (M6-10).
//
// Architecture resolution (handoff's "course-sandbox-as-real-project
// integration gap", within already-settled scope — grill decision #1/#32):
// `createWorktree` (src/main/worktree/manager.ts) requires a real `projectId`
// registered in the GLOBAL `projects` table and a real git repo at
// `projectPath` — courses/lessons have neither, being GLOBAL-tier content
// with no "project" concept. `ensureSandboxProject` resolves this by making
// a course's sandbox mode a REAL registered project under the hood: a
// disposable git repo + a `projects` row, created once and reused across
// that course's enrollment (remembered on `course_enrollments.sandbox_project_id`/
// `_path`, GLOBAL_MIGRATIONS v10). `createWorktree` itself (via
// `runCheckInWorktree`) is called completely unmodified — the exact same
// per-project-DB/`worktree_sessions` bookkeeping every pipeline run already
// gets, just pointed at this course-owned throwaway project. For "real
// project" mode, the caller resolves the learner's own already-registered
// project id/path and passes it as `realProject` — no special-casing needed
// there, which is why `ExecutionProject` is a plain `{projectId, projectPath}`
// pair regardless of which mode produced it.
// ---------------------------------------------------------------------------

export interface ExecutionProject {
  projectId: string
  projectPath: string
}

// ---------------------------------------------------------------------------
// Enrollment bootstrap — `course_enrollments` has at most one row per course
// (no multi-profile concept, see GLOBAL_MIGRATIONS v7's comment); this is
// the one place that row is lazily created, for either sandbox-project
// bootstrap or a learner's first stage submit.
// ---------------------------------------------------------------------------

export function ensureEnrollment(db: Database.Database, courseId: string): string {
  const existing = db.prepare(`SELECT id FROM course_enrollments WHERE course_id = ?`).get(courseId) as
    | { id: string }
    | undefined
  if (existing) return existing.id

  const id = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    `INSERT INTO course_enrollments (id, course_id, started_at, updated_at) VALUES (?, ?, ?, ?)`
  ).run(id, courseId, now, now)
  return id
}

// ---------------------------------------------------------------------------
// Sandbox-mode project bootstrap
// ---------------------------------------------------------------------------

async function initGitRepo(projectPath: string): Promise<void> {
  if (existsSync(join(projectPath, '.git'))) return
  await execFileAsync('git', ['-C', projectPath, 'init'])
  await execFileAsync('git', ['-C', projectPath, 'config', 'user.email', 'sandbox@shopfloor.local'])
  await execFileAsync('git', ['-C', projectPath, 'config', 'user.name', 'Shopfloor Course Sandbox'])
  writeFileSync(join(projectPath, '.gitkeep'), '')
  await execFileAsync('git', ['-C', projectPath, 'add', '.'])
  await execFileAsync('git', ['-C', projectPath, 'commit', '-m', 'Initial sandbox commit'])
}

/**
 * Creates (once) or returns the disposable, course-owned project a
 * sandbox-mode course's code tasks execute against. Idempotent across calls
 * for the same course — see this module's header comment.
 */
export async function ensureSandboxProject(
  globalDb: Database.Database,
  courseId: string,
  sandboxRootDir: string
): Promise<ExecutionProject> {
  const enrollmentId = ensureEnrollment(globalDb, courseId)
  const enrollment = globalDb
    .prepare(`SELECT sandbox_project_id, sandbox_project_path FROM course_enrollments WHERE id = ?`)
    .get(enrollmentId) as { sandbox_project_id: string | null; sandbox_project_path: string | null }

  if (enrollment.sandbox_project_id != null && enrollment.sandbox_project_path != null) {
    return { projectId: enrollment.sandbox_project_id, projectPath: enrollment.sandbox_project_path }
  }

  const projectId = crypto.randomUUID()
  const projectPath = join(sandboxRootDir, courseId)
  mkdirSync(projectPath, { recursive: true })
  await initGitRepo(projectPath)

  const now = Date.now()
  globalDb
    .prepare(`INSERT OR IGNORE INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
    .run(projectId, `course-sandbox-${courseId}`, projectPath, now, now)
  globalDb
    .prepare(
      `UPDATE course_enrollments SET sandbox_project_id = ?, sandbox_project_path = ?, updated_at = ? WHERE id = ?`
    )
    .run(projectId, projectPath, now, enrollmentId)

  return { projectId, projectPath }
}

// ---------------------------------------------------------------------------
// Reading a stage's on-disk starting/check files (M6-09's authoring dirs)
// ---------------------------------------------------------------------------

/**
 * Merges a stage's "starting files — learner sees these" directory with its
 * "acceptance check — hidden from learner" directory into one flat file
 * list for execution (the check needs to run against the submitted starting
 * files in the same worktree root). `overrideStarting`, when given, replaces
 * the author's own files with the learner's current submission — the check
 * files always come from the author's own `check/` directory. Without it, the
 * author's solution goes over the starting files.
 */
export function loadStageExecutionFiles(
  stageDirRef: string | null,
  overrideStarting?: ExecutionFile[]
): ExecutionFile[] {
  if (stageDirRef == null) return overrideStarting ?? []
  const { starting, check, solution } = readStageFiles(stageDirRef)
  // Written in this order, so the last of two files with one name counts: the
  // solution over the starting files, and nothing over the check.
  return [...(overrideStarting ?? [...starting, ...solution]), ...check]
}

// ---------------------------------------------------------------------------
// Stage grading (dry run + learner submit) — M6-09/M6-10/M6-11 meeting point
// ---------------------------------------------------------------------------

interface StageRow {
  id: string
  lesson_id: string
  starting_files_ref: string | null
  run_command: string
  command_allowed: number
}

function getStageRow(db: Database.Database, stageId: string): StageRow {
  const row = db.prepare(`SELECT * FROM code_task_stages WHERE id = ?`).get(stageId) as StageRow | undefined
  if (!row) throw new Error(`Code task stage not found: ${stageId}`)
  return row
}

function getCourseForLesson(db: Database.Database, lessonId: string): { courseId: string; sandboxMode: string } {
  const row = db
    .prepare(
      `SELECT lessons.course_id as course_id, courses.sandbox_mode as sandbox_mode
       FROM lessons JOIN courses ON courses.id = lessons.course_id
       WHERE lessons.id = ?`
    )
    .get(lessonId) as { course_id: string; sandbox_mode: string } | undefined
  if (!row) throw new Error(`Lesson not found or has no course: ${lessonId}`)
  return { courseId: row.course_id, sandboxMode: row.sandbox_mode }
}

export function getCourseOfStage(db: Database.Database, stageId: string): string {
  return getCourseForLesson(db, getStageRow(db, stageId).lesson_id).courseId
}

export interface GradeStageOptions {
  /** 'dry-run' writes `code_task_stages.dry_run_status`; 'submit' writes
   *  `code_task_stage_progress` for `enrollmentId` (required for 'submit'). */
  mode: 'dry-run' | 'submit'
  enrollmentId?: string
  /** Required when the owning course's `sandbox_mode = 'real-project'` — the
   *  learner's own already-registered project, resolved by the caller. */
  realProject?: ExecutionProject
  /** Where sandbox-mode disposable projects live on disk. */
  sandboxRootDir: string
  /** The learner's current starting-file submission, for a 'submit' grade —
   *  omitted for a dry run, which uses the author's own solution. */
  learnerFiles?: ExecutionFile[]
  getProjectDb: (projectPath: string) => Database.Database
}

/**
 * Grades one stage for real: resolves the owning course's execution project
 * (sandbox vs. real-project per M6-11), runs the stage's check in a
 * disposable worktree, and records the result — `dry_run_status` for a dry
 * run, `code_task_stage_progress` for an explicit learner submit. Never
 * grades automatically; the caller (M6-09's dry-run button / M6-10's "Check
 * my work" explicit submit) is the only thing that invokes this.
 */
export async function gradeStage(
  globalDb: Database.Database,
  stageId: string,
  opts: GradeStageOptions
): Promise<CheckRunResult> {
  const stage = getStageRow(globalDb, stageId)
  if (stage.command_allowed !== 1) throw new Error(NOT_ALLOWED)
  const course = getCourseForLesson(globalDb, stage.lesson_id)

  const project: ExecutionProject =
    course.sandboxMode === 'real-project'
      ? requireRealProject(opts.realProject)
      : await ensureSandboxProject(globalDb, course.courseId, opts.sandboxRootDir)

  const files = loadStageExecutionFiles(
    stage.starting_files_ref,
    // Never the author's solution, or everybody would pass.
    opts.mode === 'submit' ? (opts.learnerFiles ?? readStageFiles(stage.starting_files_ref).starting) : undefined
  )
  const projectDb = opts.getProjectDb(project.projectPath)
  const env = course.sandboxMode === 'real-project' ? aboutProject(projectDb, project.projectPath) : undefined
  const result = await runCheckInWorktree(projectDb, project.projectId, project.projectPath, stage.run_command, files, { env })

  const now = Date.now()
  if (opts.mode === 'dry-run') {
    globalDb
      .prepare(`UPDATE code_task_stages SET dry_run_status = ?, updated_at = ? WHERE id = ?`)
      .run(result.passed ? 'passed' : 'failed', now, stageId)
  } else {
    if (opts.enrollmentId == null) {
      throw new Error('gradeStage: enrollmentId is required for mode "submit"')
    }
    globalDb
      .prepare(
        `INSERT INTO code_task_stage_progress (id, enrollment_id, stage_id, completed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(enrollment_id, stage_id) DO UPDATE SET completed_at = excluded.completed_at, updated_at = excluded.updated_at`
      )
      .run(crypto.randomUUID(), opts.enrollmentId, stageId, result.passed ? now : null, now, now)
  }

  return result
}

/**
 * What a check may want to know about the learner's own project. It runs in a copy of the last
 * commit, so what isn't committed yet is only in the folder of the project itself.
 * Described for course authors in docs/courses/beginner.md.
 */
function aboutProject(projectDb: Database.Database, projectPath: string): Record<string, string> {
  const runs = projectDb
    .prepare(
      `SELECT runs.id, tasks.title AS task, runs.pipeline_name AS pipeline, runs.status, runs.branch_name AS branch, runs.started_at AS startedAt
       FROM runs JOIN tasks ON tasks.id = runs.task_id
       WHERE tasks.is_evaluation = 0 ORDER BY runs.started_at DESC, runs.rowid DESC LIMIT 20`
    )
    .all() as Array<{ id: string }>
  const steps = projectDb.prepare(`SELECT step_name AS name, step_type AS type, status FROM wave_steps WHERE run_id = ? ORDER BY rowid`)
  const letPass = projectDb.prepare(`SELECT rule_id AS rule, reason FROM rule_overrides WHERE run_id = ? ORDER BY created_at`)
  return {
    SHOPFLOOR_PROJECT: projectPath,
    SHOPFLOOR_PIPELINES: JSON.stringify(pipelineSteps(projectPath)),
    SHOPFLOOR_RUNS: JSON.stringify(runs.map(({ id, ...run }) => ({ ...run, steps: steps.all(id), letPass: letPass.all(id) })))
  }
}

/** The steps of each pipeline, each with its settings and rules. Empty when the file can't be read. */
function pipelineSteps(projectPath: string): Record<string, unknown[]> {
  try {
    const config = parse(readFileSync(join(projectPath, 'shopfloor.yaml'), 'utf8')) as { pipelines?: Record<string, PipelineData> }
    return Object.fromEntries(
      Object.entries(config.pipelines ?? {}).map(([name, pipeline]) => [
        name,
        (withGraph(pipeline).nodes ?? []).map(({ step, rules }) => ({ ...step, rules }))
      ])
    )
  } catch {
    return {}
  }
}

function requireRealProject(project: ExecutionProject | undefined): ExecutionProject {
  if (project == null) {
    throw new Error('This course runs on one of your projects. Open the course and choose one first.')
  }
  return project
}

// ---------------------------------------------------------------------------
// Course-start resolution (M6-11) — which environment a learner's code tasks
// execute in once a course starts, read from `courses.sandbox_mode`.
// ---------------------------------------------------------------------------

export interface CourseExecutionMode {
  sandboxMode: 'sandbox' | 'real-project'
}

export function getCourseExecutionMode(db: Database.Database, courseId: string): CourseExecutionMode {
  const row = db.prepare(`SELECT sandbox_mode FROM courses WHERE id = ?`).get(courseId) as
    | { sandbox_mode: string }
    | undefined
  if (!row) throw new Error(`Course not found: ${courseId}`)
  return { sandboxMode: row.sandbox_mode as 'sandbox' | 'real-project' }
}

export function setCourseSandboxMode(
  db: Database.Database,
  courseId: string,
  sandboxMode: 'sandbox' | 'real-project'
): void {
  db.prepare(`UPDATE courses SET sandbox_mode = ?, updated_at = ? WHERE id = ?`).run(sandboxMode, Date.now(), courseId)
}
