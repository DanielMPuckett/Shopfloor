import { describe, it, expect } from 'vitest'
import { getDatabase } from '../db/database'
import {
  createTutorRuleSet,
  getTutorRuleSet,
  replaceTutorRuleSet,
  resolveEffectiveTutorRules,
  checkTutorFileWrite,
  getGradedFilePathsForLesson,
  buildTutorInvocationContext
} from '../courses/tutor-rules-service'

function makeDb() {
  return getDatabase(':memory:', 'global')
}

function makeCourseAndLesson(db: ReturnType<typeof makeDb>) {
  const now = Date.now()
  const courseId = crypto.randomUUID()
  const lessonId = crypto.randomUUID()
  db.prepare(
    `INSERT INTO courses (id, title, description, version_stamp, sandbox_mode, created_at, updated_at)
     VALUES (?, 'Course', NULL, 'v1', 'sandbox', ?, ?)`
  ).run(courseId, now, now)
  db.prepare(
    `INSERT INTO lessons (id, course_id, title, created_at, updated_at) VALUES (?, ?, 'Lesson', ?, ?)`
  ).run(lessonId, courseId, now, now)
  return { courseId, lessonId }
}

describe('createTutorRuleSet / getTutorRuleSet', () => {
  it('round-trips a rule set in authored order', () => {
    const db = makeDb()
    const id = createTutorRuleSet(db, [
      { tier: 'locked', label: "Can't run commands outside the sandbox" },
      { tier: 'recommended', label: 'Point to lesson text first' }
    ])

    const rules = getTutorRuleSet(db, id)
    expect(rules).toHaveLength(2)
    expect(rules?.[0].tier).toBe('locked')
    expect(rules?.[1].tier).toBe('recommended')
    db.close()
  })

  it('returns undefined for a set that does not exist', () => {
    const db = makeDb()
    expect(getTutorRuleSet(db, 'nope')).toBeUndefined()
    db.close()
  })
})

describe('replaceTutorRuleSet — full replace, never layered', () => {
  it('fully replaces the rule list, not merges it', () => {
    const db = makeDb()
    const id = createTutorRuleSet(db, [{ tier: 'locked', label: 'Original rule' }])

    replaceTutorRuleSet(db, id, [{ tier: 'recommended', label: 'Replacement rule' }])

    const rules = getTutorRuleSet(db, id)
    expect(rules).toHaveLength(1)
    expect(rules?.[0].label).toBe('Replacement rule')
    db.close()
  })

  it('creates the set if the given id does not exist yet', () => {
    const db = makeDb()
    const freshId = crypto.randomUUID()
    replaceTutorRuleSet(db, freshId, [{ tier: 'overridable', label: 'New rule' }])
    expect(getTutorRuleSet(db, freshId)?.[0].label).toBe('New rule')
    db.close()
  })
})

describe('resolveEffectiveTutorRules — the AC proof point: lesson override LOOSENS a course-level lock', () => {
  it('a lesson with no override inherits the course default wholesale', () => {
    const db = makeDb()
    const courseDefault = createTutorRuleSet(db, [{ tier: 'locked', label: "Can't reveal test assertions" }])

    const effective = resolveEffectiveTutorRules(db, courseDefault, null)
    expect(effective).toHaveLength(1)
    expect(effective[0].tier).toBe('locked')
    db.close()
  })

  it('a lesson override fully replaces the course default — including dropping a locked restriction', () => {
    const db = makeDb()
    const courseDefault = createTutorRuleSet(db, [
      { tier: 'locked', label: "Can't reveal test assertions" }
    ])
    // The lesson's own set has NO equivalent restriction at all — this is
    // the "loosens a course-level lock" case: full replace means the locked
    // rule simply isn't part of the effective set anymore, with no merge
    // step that could re-introduce it.
    const lessonOverride = createTutorRuleSet(db, [
      { tier: 'recommended', label: 'Feel free to discuss the approach' }
    ])

    const effective = resolveEffectiveTutorRules(db, courseDefault, lessonOverride)
    expect(effective).toHaveLength(1)
    expect(effective[0].tier).toBe('recommended')
    expect(effective.some((r) => r.tier === 'locked')).toBe(false)
    db.close()
  })

  it('a lesson override of an EMPTY set still wins outright over the course default', () => {
    const db = makeDb()
    const courseDefault = createTutorRuleSet(db, [{ tier: 'locked', label: 'Restriction' }])
    const emptyOverride = createTutorRuleSet(db, [])

    expect(resolveEffectiveTutorRules(db, courseDefault, emptyOverride)).toEqual([])
    db.close()
  })
})

describe('checkTutorFileWrite — graded-file guardrail, no bypass regardless of configured rules', () => {
  it('refuses a write to the stage test_path even with no rules configured at all', () => {
    const db = makeDb()
    const { lessonId } = makeCourseAndLesson(db)
    const now = Date.now()
    db.prepare(
      `INSERT INTO code_task_stages (id, lesson_id, stage_order, test_path, run_command, created_at, updated_at)
       VALUES (?, ?, 0, 'tests/solution.test.ts', 'npm test', ?, ?)`
    ).run(crypto.randomUUID(), lessonId, now, now)

    const result = checkTutorFileWrite(db, lessonId, 'tests/solution.test.ts')
    expect(result.allowed).toBe(false)
    expect(result.reason).toMatch(/guardrail/i)
    db.close()
  })

  it('refuses a write to the stage starting_files_ref too', () => {
    const db = makeDb()
    const { lessonId } = makeCourseAndLesson(db)
    const now = Date.now()
    db.prepare(
      `INSERT INTO code_task_stages (id, lesson_id, stage_order, starting_files_ref, test_path, run_command, created_at, updated_at)
       VALUES (?, ?, 0, 'src/solution.ts', '', '', ?, ?)`
    ).run(crypto.randomUUID(), lessonId, now, now)

    expect(checkTutorFileWrite(db, lessonId, 'src/solution.ts').allowed).toBe(false)
    db.close()
  })

  it('allows a write to a file that is not one of the lesson graded files', () => {
    const db = makeDb()
    const { lessonId } = makeCourseAndLesson(db)
    const now = Date.now()
    db.prepare(
      `INSERT INTO code_task_stages (id, lesson_id, stage_order, test_path, run_command, created_at, updated_at)
       VALUES (?, ?, 0, 'tests/solution.test.ts', '', ?, ?)`
    ).run(crypto.randomUUID(), lessonId, now, now)

    const result = checkTutorFileWrite(db, lessonId, 'src/scratchpad.ts')
    expect(result.allowed).toBe(true)
    expect(result.reason).toBeNull()
    db.close()
  })

  it('getGradedFilePathsForLesson excludes blank test_path/starting_files_ref', () => {
    const db = makeDb()
    const { lessonId } = makeCourseAndLesson(db)
    const now = Date.now()
    db.prepare(
      `INSERT INTO code_task_stages (id, lesson_id, stage_order, test_path, run_command, created_at, updated_at)
       VALUES (?, ?, 0, '', '', ?, ?)`
    ).run(crypto.randomUUID(), lessonId, now, now)

    expect(getGradedFilePathsForLesson(db, lessonId)).toEqual([])
    db.close()
  })
})

describe('buildTutorInvocationContext — reactive-only hook for M6-08', () => {
  it('throws when learnerAsk is empty — no way to invoke the tutor without one', () => {
    const db = makeDb()
    expect(() =>
      buildTutorInvocationContext(db, { learnerAsk: '', courseDefaultRulesRef: null, lessonRulesRef: null })
    ).toThrow(/learner ask/i)
    db.close()
  })

  it('resolves the effective rules alongside the given learnerAsk', () => {
    const db = makeDb()
    const ref = createTutorRuleSet(db, [{ tier: 'recommended', label: 'Be concise' }])
    const ctx = buildTutorInvocationContext(db, {
      learnerAsk: 'How do loops work?',
      courseDefaultRulesRef: ref,
      lessonRulesRef: undefined
    })
    expect(ctx.learnerAsk).toBe('How do loops work?')
    expect(ctx.effectiveRules).toHaveLength(1)
    db.close()
  })
})
