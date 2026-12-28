import type Database from 'better-sqlite3'

// ---------------------------------------------------------------------------
// Tutor rules engine (M6-07) — storage + enforcement for a course/lesson's
// tutor-agent conduct rules. Reuses ONLY the tier vocabulary (locked /
// overridable / recommended) from Milestone 1's `Rule` type
// (src/shared/pipeline-types.ts) — not the full pipeline `Rule` shape and
// not `governanceScope` (dropped entirely, per the developer's resolution of
// TutorRulesEditor.stories.tsx's open question: a tutor rule only ever
// governs the tutor, there's no second actor symmetrical to "the human
// developer" to scope it to).
//
// Storage: `tutor_rule_sets` + `tutor_rules` (GLOBAL_MIGRATIONS v9,
// src/main/db/database.ts). A rule *set* is referenced opaquely by
// `courses.default_tutor_rules_ref` / `lessons.tutor_rules_ref` (both exist
// from Phase 1 as plain TEXT columns, not SQL foreign keys — same
// cross-table-reference convention `library-service.ts` uses between the
// global and per-project DBs, just within one database here).
//
// Resolution is FULL REPLACE, never layered (grill decision #23, confirmed
// by the developer): a lesson with a non-null `tutorRulesRef` uses ONLY its
// own rule set; NULL inherits the course default wholesale. This is why a
// lesson override can LOOSEN a course-level lock — the lesson's own set
// simply never contains the course's restrictive rule, and there is no
// merge step that could re-introduce it.
//
// The ONE rule this system enforces mechanically — the tutor may never
// write directly into a code task's graded file(s) — is NOT a row in
// `tutor_rules` at all. It is a hardcoded, always-on check
// (`isGradedFileWriteBlocked`/`checkTutorFileWrite` below), same
// locked-rule-has-no-bypass-path precedent as
// `rule-override-service.ts`/`runner.ts`'s pipeline rule enforcement — no
// configured rule, of any tier, can ever allow this write.
// ---------------------------------------------------------------------------

export type TutorRuleTier = 'locked' | 'overridable' | 'recommended'

export interface TutorRule {
  id: string
  tier: TutorRuleTier
  label: string
}

export interface TutorRuleInput {
  tier: TutorRuleTier
  label: string
}

interface TutorRuleRow {
  id: string
  rule_set_id: string
  rule_order: number
  tier: TutorRuleTier
  label: string
  created_at: number
}

function rowToRule(row: TutorRuleRow): TutorRule {
  return { id: row.id, tier: row.tier, label: row.label }
}

/** Creates a new, empty-or-populated tutor rule set and returns its id. */
export function createTutorRuleSet(db: Database.Database, rules: TutorRuleInput[] = []): string {
  const setId = crypto.randomUUID()
  const now = Date.now()

  const createSet = db.transaction(() => {
    db.prepare(
      `INSERT INTO tutor_rule_sets (id, created_at, updated_at) VALUES (?, ?, ?)`
    ).run(setId, now, now)
    insertRules(db, setId, rules)
  })
  createSet()

  return setId
}

function insertRules(db: Database.Database, setId: string, rules: TutorRuleInput[]): void {
  const now = Date.now()
  const insert = db.prepare(
    `INSERT INTO tutor_rules (id, rule_set_id, rule_order, tier, label, created_at)
     VALUES (@id, @rule_set_id, @rule_order, @tier, @label, @created_at)`
  )
  rules.forEach((rule, index) => {
    insert.run({
      id: crypto.randomUUID(),
      rule_set_id: setId,
      rule_order: index,
      tier: rule.tier,
      label: rule.label,
      created_at: now
    })
  })
}

/** All rules in a set, in authored order. Returns `undefined` if the set doesn't exist. */
export function getTutorRuleSet(db: Database.Database, ruleSetId: string): TutorRule[] | undefined {
  const set = db.prepare(`SELECT id FROM tutor_rule_sets WHERE id = ?`).get(ruleSetId) as
    | { id: string }
    | undefined
  if (!set) return undefined

  const rows = db
    .prepare(`SELECT * FROM tutor_rules WHERE rule_set_id = ? ORDER BY rule_order ASC`)
    .all(ruleSetId) as TutorRuleRow[]
  return rows.map(rowToRule)
}

/**
 * Full-replace write: every existing rule in the set is deleted and the
 * given rules are inserted in their place — never layered/merged with what
 * was there before (grill decision #23). Creates the set if `ruleSetId`
 * doesn't exist yet, so a caller can pass a freshly-minted id and populate
 * it in one call.
 */
export function replaceTutorRuleSet(
  db: Database.Database,
  ruleSetId: string,
  rules: TutorRuleInput[]
): void {
  const now = Date.now()
  const replace = db.transaction(() => {
    const existing = db.prepare(`SELECT id FROM tutor_rule_sets WHERE id = ?`).get(ruleSetId)
    if (!existing) {
      db.prepare(`INSERT INTO tutor_rule_sets (id, created_at, updated_at) VALUES (?, ?, ?)`).run(
        ruleSetId,
        now,
        now
      )
    } else {
      db.prepare(`UPDATE tutor_rule_sets SET updated_at = ? WHERE id = ?`).run(now, ruleSetId)
    }
    db.prepare(`DELETE FROM tutor_rules WHERE rule_set_id = ?`).run(ruleSetId)
    insertRules(db, ruleSetId, rules)
  })
  replace()
}

/**
 * Resolves which rule set actually governs a lesson's tutor — full replace,
 * never layered. A non-null `lessonRulesRef` wins outright, even if it's an
 * empty set (an author explicitly choosing "no extra rules" for this lesson
 * is a real, distinct choice from "inherit the course default"). Only a
 * `null`/`undefined` `lessonRulesRef` falls back to the course default.
 */
export function resolveEffectiveTutorRules(
  db: Database.Database,
  courseDefaultRulesRef: string | null,
  lessonRulesRef: string | null | undefined
): TutorRule[] {
  const ref = lessonRulesRef ?? courseDefaultRulesRef
  if (ref == null) return []
  return getTutorRuleSet(db, ref) ?? []
}

// ---------------------------------------------------------------------------
// Hardcoded guardrail — the ONE mechanically-enforced rule, with no bypass
// path regardless of any configured rule's tier.
// ---------------------------------------------------------------------------

function normalizePath(path: string): string {
  return path.trim().replace(/\\/g, '/').replace(/^\.\//, '')
}

/** True if `filePath` is one of the lesson's graded files, by plain path equality. */
export function isGradedFileWriteBlocked(filePath: string, gradedFilePaths: string[]): boolean {
  const normalizedTarget = normalizePath(filePath)
  return gradedFilePaths.some((p) => normalizePath(p) === normalizedTarget)
}

/**
 * The lesson's graded files — `code_task_stages.test_path` plus the stage's
 * starting-files reference, per the handoff ("the files
 * `code_task_stages.test_path`/the stage's starting files that the
 * acceptance check grades"). Empty strings are excluded (a stage authored
 * without a test_path yet has nothing to protect).
 */
export function getGradedFilePathsForLesson(db: Database.Database, lessonId: string): string[] {
  const rows = db
    .prepare(`SELECT test_path, starting_files_ref FROM code_task_stages WHERE lesson_id = ?`)
    .all(lessonId) as Array<{ test_path: string; starting_files_ref: string | null }>

  const paths: string[] = []
  for (const row of rows) {
    if (row.test_path.trim() !== '') paths.push(row.test_path)
    if (row.starting_files_ref != null && row.starting_files_ref.trim() !== '') {
      paths.push(row.starting_files_ref)
    }
  }
  return paths
}

export interface TutorFileWriteCheckResult {
  allowed: boolean
  reason: string | null
}

/**
 * The enforcement entry point for "may the tutor write this file right
 * now?" — checks the hardcoded guardrail ONLY. This is deliberately not
 * wired to any configured rule's tier: per the AC ("An attempt to write the
 * graded file is refused regardless of any configured rule"), no rule of any
 * tier can ever permit this write, so there is nothing for a tier check to
 * add here. The author's own rules (resolved via
 * `resolveEffectiveTutorRules`) are plain-English guidance handed to the
 * tutor agent as context/instructions at invocation time (M6-08's job) —
 * they are not machine-checkable conditions this function evaluates.
 */
export function checkTutorFileWrite(
  db: Database.Database,
  lessonId: string,
  filePath: string
): TutorFileWriteCheckResult {
  const gradedPaths = getGradedFilePathsForLesson(db, lessonId)
  if (isGradedFileWriteBlocked(filePath, gradedPaths)) {
    return {
      allowed: false,
      reason: 'Built-in guardrail: the tutor can never write directly to this lesson\'s graded file(s).'
    }
  }
  return { allowed: true, reason: null }
}

// ---------------------------------------------------------------------------
// M6-08 contract hook — the tutor's entry point must always take a
// `learnerAsk` with no way to invoke it without one (reactive-only is a hard
// invariant, grill decision #12). This phase only builds the resolve step;
// the actual agent-invocation layer enforcing this at the call site is
// M6-08's job.
// ---------------------------------------------------------------------------

export interface TutorInvocationContext {
  /** Non-empty by construction — see the throw below. */
  learnerAsk: string
  effectiveRules: TutorRule[]
}

/**
 * Builds the context M6-08's tutor invocation will need: the resolved rule
 * set plus the triggering learner ask. Throws if `learnerAsk` is empty —
 * there is deliberately no way to obtain a `TutorInvocationContext` without
 * a real learner ask, so M6-08's entry point can require one of these to
 * invoke the tutor at all, making "never acts without a preceding learner
 * ask" structurally true rather than a convention someone has to remember.
 */
export function buildTutorInvocationContext(
  db: Database.Database,
  params: {
    learnerAsk: string
    courseDefaultRulesRef: string | null
    lessonRulesRef: string | null | undefined
  }
): TutorInvocationContext {
  if (typeof params.learnerAsk !== 'string' || params.learnerAsk.trim() === '') {
    throw new Error('The tutor cannot be invoked without a preceding learner ask (reactive-only invariant).')
  }
  return {
    learnerAsk: params.learnerAsk,
    effectiveRules: resolveEffectiveTutorRules(db, params.courseDefaultRulesRef, params.lessonRulesRef)
  }
}
