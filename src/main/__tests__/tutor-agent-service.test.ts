import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { getDatabase } from '../db/database'
import { buildTutorInvocationContext } from '../courses/tutor-rules-service'
import { invokeTutorFileWrite } from '../courses/tutor-agent-service'
import { listLessonActivity, recordLearnerAsk } from '../courses/lesson-activity-service'
import type Database from 'better-sqlite3'

// ---------------------------------------------------------------------------
// M6-08 — tests the refusal/redirect two-entry-in-order AC directly, plus
// the structural reactive-only invariant (no path to invoke without a
// learner ask).
// ---------------------------------------------------------------------------

const tempDirs: string[] = []
function makeSandboxDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'shopfloor-tutor-agent-test-'))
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

function seedLesson(db: Database.Database, lessonId: string, courseId: string): void {
  const now = Date.now()
  db.prepare(
    `INSERT INTO courses (id, title, version_stamp, created_at, updated_at) VALUES (?, 'C', 'v1', ?, ?)`
  ).run(courseId, now, now)
  db.prepare(
    `INSERT INTO lessons (id, course_id, title, created_at, updated_at) VALUES (?, ?, 'L', ?, ?)`
  ).run(lessonId, courseId, now, now)
}

function seedGradedStage(db: Database.Database, lessonId: string, testPath: string): void {
  const now = Date.now()
  db.prepare(
    `INSERT INTO code_task_stages (id, lesson_id, stage_order, test_path, run_command, created_at, updated_at)
     VALUES (?, ?, 0, ?, 'echo ok', ?, ?)`
  ).run(crypto.randomUUID(), lessonId, testPath, now, now)
}

describe('invokeTutorFileWrite (M6-08)', () => {
  let db: Database.Database
  let lessonId: string
  let courseId: string

  beforeEach(() => {
    db = makeDb()
    lessonId = crypto.randomUUID()
    courseId = crypto.randomUUID()
    seedLesson(db, lessonId, courseId)
  })

  it('on an allowed write, logs exactly one tutor action entry and writes the real file', () => {
    const sandboxDir = makeSandboxDir()
    const context = buildTutorInvocationContext(db, {
      learnerAsk: 'can you show me a loop example?',
      courseDefaultRulesRef: null,
      lessonRulesRef: null
    })

    const outcome = invokeTutorFileWrite(db, context, lessonId, sandboxDir, {
      filePath: 'scratch-notes.ts',
      content: 'const x = 1'
    })

    expect(outcome.blocked).toBe(false)
    expect(outcome.entries).toHaveLength(1)
    expect(outcome.entries[0].kind).toBe('action')
    expect(existsSync(join(sandboxDir, 'scratch-notes.ts'))).toBe(true)
    expect(readFileSync(join(sandboxDir, 'scratch-notes.ts'), 'utf8')).toBe('const x = 1')
  })

  it('on a refused write (graded file), produces exactly two feed entries IN ORDER: refusal, then the permitted redirect action', () => {
    seedGradedStage(db, lessonId, 'arrays.ts')
    const sandboxDir = makeSandboxDir()
    const context = buildTutorInvocationContext(db, {
      learnerAsk: 'can you just fix it for me?',
      courseDefaultRulesRef: null,
      lessonRulesRef: null
    })

    const outcome = invokeTutorFileWrite(db, context, lessonId, sandboxDir, {
      filePath: 'arrays.ts',
      content: 'function countItems() {}'
    })

    expect(outcome.blocked).toBe(true)
    expect(outcome.entries).toHaveLength(2)
    expect(outcome.entries[0].kind).toBe('blocked')
    expect(outcome.entries[0].content).toContain('arrays.ts')
    expect(outcome.entries[1].kind).toBe('action')
    expect(outcome.entries[1].content).toContain('instead')

    // The graded file itself was never written.
    expect(existsSync(join(sandboxDir, 'arrays.ts'))).toBe(false)
    // A redirect scratch file was written for real.
    expect(existsSync(join(sandboxDir, 'scratch-arrays.ts'))).toBe(true)

    // Ordering is also durable in the persisted feed, not just the return value.
    const feed = listLessonActivity(db, lessonId)
    const feedKinds = feed.map((e) => e.kind)
    const blockedIdx = feedKinds.indexOf('blocked')
    const actionAfterBlockedIdx = feedKinds.indexOf('action', blockedIdx)
    expect(blockedIdx).toBeGreaterThanOrEqual(0)
    expect(actionAfterBlockedIdx).toBe(blockedIdx + 1)
  })

  it('the reactive-only invariant is structural: buildTutorInvocationContext throws without a learner ask, so invokeTutorFileWrite can never be reached without one', () => {
    expect(() =>
      buildTutorInvocationContext(db, { learnerAsk: '', courseDefaultRulesRef: null, lessonRulesRef: null })
    ).toThrow()
    expect(() =>
      buildTutorInvocationContext(db, { learnerAsk: '   ', courseDefaultRulesRef: null, lessonRulesRef: null })
    ).toThrow()
  })

  it('a learner ask and the subsequent blocked/redirect entries appear in the feed in chronological order', () => {
    seedGradedStage(db, lessonId, 'arrays.ts')
    const sandboxDir = makeSandboxDir()
    recordLearnerAsk(db, lessonId, 'can you just fix it for me?')
    const context = buildTutorInvocationContext(db, {
      learnerAsk: 'can you just fix it for me?',
      courseDefaultRulesRef: null,
      lessonRulesRef: null
    })
    invokeTutorFileWrite(db, context, lessonId, sandboxDir, { filePath: 'arrays.ts', content: 'x' })

    const feed = listLessonActivity(db, lessonId)
    expect(feed.map((e) => e.kind)).toEqual(['ask', 'blocked', 'action'])
    expect(feed.map((e) => e.actor)).toEqual(['learner', 'tutor', 'tutor'])
  })
})
