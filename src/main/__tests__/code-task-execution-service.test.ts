import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'

// ---------------------------------------------------------------------------
// Mock only `execFile` (createWorktree's `git` calls) — `spawn` stays real so
// `gradeStage`'s run_command actually executes under real Node, the same
// real-execution model the AC requires ("via a real worktree run").
// ---------------------------------------------------------------------------
const mockExecFile = vi.fn((...args: unknown[]) => {
  const callback = args[args.length - 1] as (err: null, out: { stdout: string; stderr: string }) => void
  callback(null, { stdout: '', stderr: '' })
})
vi.mock('child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('child_process')>()
  return { ...actual, execFile: (...args: unknown[]) => mockExecFile(...args) }
})
vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))

import { getDatabase } from '../db/database'
import { gradeStage, checkPublishGate, ensureEnrollment } from '../courses/code-task-execution-service'

const tempDirs: string[] = []
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'shopfloor-code-task-exec-test-'))
  tempDirs.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of tempDirs) {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      /* best-effort */
    }
  }
})

function makeDb(): Database.Database {
  return getDatabase(':memory:', 'global')
}

function seedCourseLessonStage(
  db: Database.Database,
  opts: { runCommand: string }
): { courseId: string; lessonId: string; stageId: string } {
  const now = Date.now()
  const courseId = crypto.randomUUID()
  const lessonId = crypto.randomUUID()
  const stageId = crypto.randomUUID()
  db.prepare(
    `INSERT INTO courses (id, title, version_stamp, created_at, updated_at) VALUES (?, 'C', 'v1', ?, ?)`
  ).run(courseId, now, now)
  db.prepare(
    `INSERT INTO lessons (id, course_id, title, created_at, updated_at) VALUES (?, ?, 'L', ?, ?)`
  ).run(lessonId, courseId, now, now)
  db.prepare(
    `INSERT INTO code_task_stages (id, lesson_id, stage_order, test_path, run_command, created_at, updated_at)
     VALUES (?, ?, 0, 'noop.spec.js', ?, ?, ?)`
  ).run(stageId, lessonId, opts.runCommand, now, now)
  return { courseId, lessonId, stageId }
}

const getProjectDb = (() => {
  const cache = new Map<string, Database.Database>()
  return (projectPath: string): Database.Database => {
    if (!cache.has(projectPath)) {
      cache.set(projectPath, getDatabase(join(projectPath, '.shopfloor', 'state.db'), 'project'))
    }
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return cache.get(projectPath)!
  }
})()

describe('gradeStage (M6-10) — sandbox-mode real worktree execution', () => {
  let db: Database.Database

  beforeEach(() => {
    db = makeDb()
  })

  it('a passing run_command marks dry_run_status passed for a dry run, and does not touch stage progress', async () => {
    const { lessonId, stageId } = seedCourseLessonStage(db, { runCommand: 'node -e "process.exit(0)"' })
    const sandboxRootDir = makeTempDir()

    const result = await gradeStage(db, stageId, { mode: 'dry-run', sandboxRootDir, getProjectDb })

    expect(result.passed).toBe(true)
    const row = db.prepare(`SELECT dry_run_status FROM code_task_stages WHERE id = ?`).get(stageId) as {
      dry_run_status: string
    }
    expect(row.dry_run_status).toBe('passed')

    // Explicit-submit-only: a dry run must never write learner progress.
    const progress = db.prepare(`SELECT COUNT(*) as cnt FROM code_task_stage_progress`).get() as { cnt: number }
    expect(progress.cnt).toBe(0)
    expect(lessonId).toBeTypeOf('string')
  }, 15000)

  it('a failing run_command marks dry_run_status failed', async () => {
    const { stageId } = seedCourseLessonStage(db, { runCommand: 'node -e "process.exit(1)"' })
    const sandboxRootDir = makeTempDir()

    const result = await gradeStage(db, stageId, { mode: 'dry-run', sandboxRootDir, getProjectDb })

    expect(result.passed).toBe(false)
    const row = db.prepare(`SELECT dry_run_status FROM code_task_stages WHERE id = ?`).get(stageId) as {
      dry_run_status: string
    }
    expect(row.dry_run_status).toBe('failed')
  }, 15000)

  it('an explicit learner submit (mode: "submit") writes code_task_stage_progress, scoped to the real enrollment', async () => {
    const { courseId, stageId } = seedCourseLessonStage(db, { runCommand: 'node -e "process.exit(0)"' })
    const sandboxRootDir = makeTempDir()
    const enrollmentId = ensureEnrollment(db, courseId)

    const result = await gradeStage(db, stageId, {
      mode: 'submit',
      enrollmentId,
      sandboxRootDir,
      getProjectDb
    })

    expect(result.passed).toBe(true)
    const row = db
      .prepare(`SELECT completed_at FROM code_task_stage_progress WHERE enrollment_id = ? AND stage_id = ?`)
      .get(enrollmentId, stageId) as { completed_at: number | null } | undefined
    expect(row?.completed_at).toBeTypeOf('number')
  }, 15000)

  it('"submit" mode requires an enrollmentId — grading is never automatic', async () => {
    const { stageId } = seedCourseLessonStage(db, { runCommand: 'node -e "process.exit(0)"' })
    const sandboxRootDir = makeTempDir()

    await expect(gradeStage(db, stageId, { mode: 'submit', sandboxRootDir, getProjectDb })).rejects.toThrow(
      /enrollmentId/
    )
  }, 15000)

  it('reuses the same disposable sandbox project across repeated calls for the same course', async () => {
    const { courseId, stageId } = seedCourseLessonStage(db, { runCommand: 'node -e "process.exit(0)"' })
    const sandboxRootDir = makeTempDir()

    await gradeStage(db, stageId, { mode: 'dry-run', sandboxRootDir, getProjectDb })
    const enrollmentAfterFirst = db
      .prepare(`SELECT sandbox_project_id, sandbox_project_path FROM course_enrollments WHERE course_id = ?`)
      .get(courseId) as { sandbox_project_id: string; sandbox_project_path: string }

    await gradeStage(db, stageId, { mode: 'dry-run', sandboxRootDir, getProjectDb })
    const enrollmentAfterSecond = db
      .prepare(`SELECT sandbox_project_id, sandbox_project_path FROM course_enrollments WHERE course_id = ?`)
      .get(courseId) as { sandbox_project_id: string; sandbox_project_path: string }

    expect(enrollmentAfterSecond.sandbox_project_id).toBe(enrollmentAfterFirst.sandbox_project_id)
    expect(enrollmentAfterSecond.sandbox_project_path).toBe(enrollmentAfterFirst.sandbox_project_path)
  }, 15000)
})

describe('checkPublishGate (M6-09)', () => {
  let db: Database.Database
  beforeEach(() => {
    db = makeDb()
  })

  function seedStage(lessonId: string, order: number, status: string): void {
    const now = Date.now()
    db.prepare(
      `INSERT INTO code_task_stages (id, lesson_id, stage_order, test_path, run_command, dry_run_status, created_at, updated_at)
       VALUES (?, ?, ?, 't.js', 'node t.js', ?, ?, ?)`
    ).run(crypto.randomUUID(), lessonId, order, status, now, now)
  }

  it('blocks publish when ANY stage has not passed — not just the one being edited', () => {
    const now = Date.now()
    const courseId = crypto.randomUUID()
    const lessonId = crypto.randomUUID()
    db.prepare(`INSERT INTO courses (id, title, version_stamp, created_at, updated_at) VALUES (?, 'C', 'v1', ?, ?)`).run(
      courseId,
      now,
      now
    )
    db.prepare(`INSERT INTO lessons (id, course_id, title, created_at, updated_at) VALUES (?, ?, 'L', ?, ?)`).run(
      lessonId,
      courseId,
      now,
      now
    )
    seedStage(lessonId, 0, 'passed')
    seedStage(lessonId, 1, 'passed')
    seedStage(lessonId, 2, 'failed')

    const gate = checkPublishGate(db, lessonId)
    expect(gate.canPublish).toBe(false)
    expect(gate.failingStages).toHaveLength(1)
    expect(gate.failingStages[0].stageOrder).toBe(2)
  })

  it('allows publish once every stage has passed', () => {
    const now = Date.now()
    const courseId = crypto.randomUUID()
    const lessonId = crypto.randomUUID()
    db.prepare(`INSERT INTO courses (id, title, version_stamp, created_at, updated_at) VALUES (?, 'C', 'v1', ?, ?)`).run(
      courseId,
      now,
      now
    )
    db.prepare(`INSERT INTO lessons (id, course_id, title, created_at, updated_at) VALUES (?, ?, 'L', ?, ?)`).run(
      lessonId,
      courseId,
      now,
      now
    )
    seedStage(lessonId, 0, 'passed')
    seedStage(lessonId, 1, 'passed')

    const gate = checkPublishGate(db, lessonId)
    expect(gate.canPublish).toBe(true)
    expect(gate.failingStages).toHaveLength(0)
  })
})
