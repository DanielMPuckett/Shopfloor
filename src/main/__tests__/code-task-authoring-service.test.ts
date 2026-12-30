import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { mkdtempSync, rmSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'
import { listStages, saveStages } from '../courses/code-task-authoring-service'

const tempDirs: string[] = []
function makeStagesRootDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'shopfloor-code-task-authoring-test-'))
  tempDirs.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of tempDirs) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
    } catch {
      /* best-effort */
    }
  }
})

function makeDb(): Database.Database {
  return getDatabase(':memory:', 'global')
}

function seedLesson(db: Database.Database): string {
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
  return lessonId
}

describe('saveStages / listStages (M6-09)', () => {
  let db: Database.Database
  let stagesRootDir: string

  beforeEach(() => {
    db = makeDb()
    stagesRootDir = makeStagesRootDir()
  })

  it('creates real on-disk starting/ and check/ directories per stage', () => {
    const lessonId = seedLesson(db)
    const saved = saveStages(db, lessonId, stagesRootDir, [
      { testPath: 'a.spec.ts', runCommand: 'pnpm test', hints: ['hint one', 'hint two'] }
    ])

    expect(saved).toHaveLength(1)
    expect(saved[0].hints).toEqual(['hint one', 'hint two'])
    expect(saved[0].startingFilesRef).not.toBeNull()
    expect(existsSync(join(saved[0].startingFilesRef as string, 'starting'))).toBe(true)
    expect(existsSync(join(saved[0].startingFilesRef as string, 'check'))).toBe(true)
  })

  it('upserts by id — editing an existing stage keeps its id and directory, does not delete+reinsert', () => {
    const lessonId = seedLesson(db)
    const first = saveStages(db, lessonId, stagesRootDir, [
      { testPath: 'a.spec.ts', runCommand: 'pnpm test', hints: [] }
    ])
    const stageId = first[0].id

    const second = saveStages(db, lessonId, stagesRootDir, [
      { id: stageId, testPath: 'a.spec.ts', runCommand: 'pnpm test --changed', hints: ['new hint'] }
    ])

    expect(second).toHaveLength(1)
    expect(second[0].id).toBe(stageId)
    expect(second[0].runCommand).toBe('pnpm test --changed')
    expect(second[0].hints).toEqual(['new hint'])
  })

  it('resets dry_run_status to not_run on any edit to an existing stage', () => {
    const lessonId = seedLesson(db)
    const first = saveStages(db, lessonId, stagesRootDir, [
      { testPath: 'a.spec.ts', runCommand: 'pnpm test', hints: [] }
    ])
    const stageId = first[0].id
    db.prepare(`UPDATE code_task_stages SET dry_run_status = 'passed' WHERE id = ?`).run(stageId)

    const second = saveStages(db, lessonId, stagesRootDir, [
      { id: stageId, testPath: 'a.spec.ts', runCommand: 'pnpm test --changed', hints: [] }
    ])
    expect(second[0].dryRunStatus).toBe('not_run')
  })

  it('removes a stage no longer present in the save, in lesson_id, stage_order order for the rest', () => {
    const lessonId = seedLesson(db)
    const first = saveStages(db, lessonId, stagesRootDir, [
      { testPath: 'a.spec.ts', runCommand: 'pnpm test a', hints: [] },
      { testPath: 'b.spec.ts', runCommand: 'pnpm test b', hints: [] }
    ])
    const keepId = first[0].id

    const second = saveStages(db, lessonId, stagesRootDir, [
      { id: keepId, testPath: 'a.spec.ts', runCommand: 'pnpm test a', hints: [] }
    ])

    expect(second).toHaveLength(1)
    expect(second[0].id).toBe(keepId)
    expect(listStages(db, lessonId)).toHaveLength(1)
  })
})
