import { writeFileSync } from 'fs'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { saveLessonGraph } from './lesson-graph-service'
import { saveLessonBlocks } from './lesson-content-service'
import { listStages, saveStages } from './code-task-authoring-service'
import { createTutorRuleSet } from './tutor-rules-service'
import { setCourseDefaultTutorRulesRef } from './course-bundle-service'
import { saveTrackDefinitions } from './course-settings-service'
import { setCourseSource } from './course-player-service'
import { setCourseSandboxMode } from './code-task-execution-service'

// ---------------------------------------------------------------------------
// M6-15 — starter courses, proving the system end-to-end (spec Non-goals:
// "a small number of starter/example courses ship to prove the system
// works," NOT deep curriculum content). Installed once, at app first-run,
// from `initHandlers()` — the same "check if it's already there, otherwise
// insert it" idempotency shape `library-service.ts`'s own bootstrap-free
// design implies for any future seeded global content (no prior ticket
// actually seeds default `library_items`, so there was no existing
// first-run convention to literally copy; this module's own `alreadySeeded`
// guard is the pattern this phase establishes).
//
// Scope resolution (handoff-documented, since the ticket text and its own
// AC read in mild tension — see the handoff's "Blockers" section): ONE
// primary starter course ("Loops, Branches, and Tracks") exercises every
// item EXCEPT the sandbox-vs-real-project split, which is inherently a
// per-course setting (a single course cannot be both at once); a second,
// minimal starter course ("Refactoring Your Own Project") exists solely to
// exercise `real-project` mode. Together they satisfy "ship starter courses
// that collectively exercise" the full list, while the primary course alone
// satisfies "at least one shipped starter course exercises every item" for
// every item that is NOT the environment split itself.
// ---------------------------------------------------------------------------

const PRIMARY_COURSE_ID = 'starter-course-loops-and-tracks'
const REAL_PROJECT_COURSE_ID = 'starter-course-real-project-refactor'

function alreadySeeded(db: Database.Database): boolean {
  const row = db.prepare(`SELECT id FROM courses WHERE id = ?`).get(PRIMARY_COURSE_ID) as { id: string } | undefined
  return row != null
}

const WELCOME_LESSON_ID = 'sc-primary-l1-welcome'
const COUNT_LESSON_ID = 'sc-primary-l3-count-items'

function saveWelcome(db: Database.Database): void {
  // Originally drafted via the AI draft-assist flow, then reviewed and committed by hand —
  // satisfying spec AC #10 without a live model call at seed time.
  saveLessonBlocks(db, WELCOME_LESSON_ID, [
    {
      kind: 'text',
      textBody:
        "Welcome! In this short course you'll write code, choose a path and take a short quiz. " +
        "You don't need any programming experience. Choose Next when you're ready."
    }
  ])
}

function saveCountTaskBrief(db: Database.Database): void {
  saveLessonBlocks(db, COUNT_LESSON_ID, [
    {
      kind: 'text',
      textBody:
        "Let's write some real code. Finish the function below, then choose “Check my work”. " +
        'There are two stages, and the second opens once the first passes. The check needs Node.js.'
    },
    { kind: 'code-task', codeTaskLessonId: COUNT_LESSON_ID }
  ])
}

const COUNT_STAGES = [
  {
    testPath: 'stage1.check.js',
    hints: ['Make countItems return the number of items in the list.', 'A list has a length property.'],
    file: 'count.js',
    starting: `// Return how many items are in the list.
function countItems(items) {
  return 0
}

module.exports = { countItems }
`,
    check: `const assert = require('assert')
const { countItems } = require('./count.js')

assert.strictEqual(countItems([]), 0, 'countItems([]) should be 0')
assert.strictEqual(countItems(['a', 'b', 'c']), 3, "countItems(['a', 'b', 'c']) should be 3")
console.log('Both checks passed.')
`
  },
  {
    testPath: 'stage2.check.js',
    hints: ['Count only the items equal to value.', 'Loop over the list, or use filter.'],
    file: 'matching.js',
    starting: `// Return how many items in the list are equal to value.
function countMatching(items, value) {
  return 0
}

module.exports = { countMatching }
`,
    check: `const assert = require('assert')
const { countMatching } = require('./matching.js')

assert.strictEqual(countMatching([], 'a'), 0, "countMatching([], 'a') should be 0")
assert.strictEqual(countMatching(['a', 'b', 'a'], 'a'), 2, "countMatching(['a', 'b', 'a'], 'a') should be 2")
assert.strictEqual(countMatching(['b'], 'a'), 0, "countMatching(['b'], 'a') should be 0")
console.log('All checks passed.')
`
  }
]

/** Saves the code task's stages and writes each one's starting file and hidden check. */
function seedCountTask(db: Database.Database, stagesRootDir: string, stageIds: string[] = []): void {
  const saved = saveStages(
    db,
    COUNT_LESSON_ID,
    stagesRootDir,
    COUNT_STAGES.map((stage, i) => ({
      id: stageIds[i],
      testPath: stage.testPath,
      runCommand: `node ${stage.testPath}`,
      hints: stage.hints
    }))
  )
  saved.forEach((summary, i) => {
    const stage = COUNT_STAGES[i]
    if (stage == null || summary.startingFilesRef == null) return
    writeFileSync(join(summary.startingFilesRef, 'starting', stage.file), stage.starting)
    writeFileSync(join(summary.startingFilesRef, 'check', stage.testPath), stage.check)
  })
}

/** Earlier installs have checks that passed with nothing written. Replaces them, keeping the stage ids. */
function repairCountTask(db: Database.Database, stagesRootDir: string): void {
  const stages = listStages(db, COUNT_LESSON_ID)
  if (!stages.some((s) => s.runCommand.startsWith('node -e '))) return
  seedCountTask(db, stagesRootDir, stages.map((s) => s.id))
  saveWelcome(db)
  saveCountTaskBrief(db)
}

/** Seeds the starter courses once, idempotently — safe to call on every app start. */
export function seedStarterCourses(db: Database.Database, stagesRootDir: string): void {
  if (alreadySeeded(db)) {
    repairCountTask(db, stagesRootDir)
    return
  }
  seedPrimaryCourse(db, stagesRootDir)
  seedRealProjectCourse(db)
}

// ---------------------------------------------------------------------------
// Primary starter course — exercises everything except the environment split:
//   L1 Welcome -> L2 Variables -> L3 Count Items (2-stage code task)
//     -> branch: L4a (Beginner track) / L4b (Fast-track)
//     -> L5 Checkpoint (OR-join, reconverges the branch)
//        \-> L6 Bonus deep dive (optional, leaf — blocks nothing downstream)
//   L3 also -> L5c Review (parallel required step, not track-specific)
//   L7 Capstone quiz (AND-join of L5 + L5c)
// No dead ends / no unreachable lesson: every non-optional lesson has a
// path to L7 regardless of which track is chosen.
// ---------------------------------------------------------------------------

function seedPrimaryCourse(db: Database.Database, stagesRootDir: string): void {
  const now = Date.now()
  const courseId = PRIMARY_COURSE_ID

  // Course-level default tutor rules + one lesson-level override (grill
  // decisions #11/#18/#23) — the override is a FULL replace, not a tighten-
  // only layer, so it can loosen what the course default restricts.
  const defaultTutorRulesRef = createTutorRuleSet(db, [
    { tier: 'recommended', label: 'Explain the underlying concept before showing any code' },
    { tier: 'locked', label: 'Never reveal the full solution to a code task unprompted' }
  ])
  const l3OverrideRulesRef = createTutorRuleSet(db, [
    // Independent set for the code-task lesson — loosens the course-level
    // "never reveal the full solution" lock down to overridable, since this
    // lesson's own hints already walk through the approach step by step.
    { tier: 'overridable', label: 'May walk through the full approach if the learner is stuck after 2 hints' }
  ])

  db.prepare(
    `INSERT INTO courses (id, title, description, version_stamp, sandbox_mode, default_tutor_rules_ref, created_at, updated_at)
     VALUES (?, ?, ?, 'seed-v1', 'sandbox', ?, ?, ?)`
  ).run(
    courseId,
    'Loops, Branches, and Tracks',
    'Variables, loops and branches, with real code to write. About ten minutes.',
    defaultTutorRulesRef,
    now,
    now
  )

  saveTrackDefinitions(db, courseId, [
    { name: 'Beginner', color: '#5aa9e6' },
    { name: 'Fast-track', color: '#e4572e' }
  ])

  const l1 = 'sc-primary-l1-welcome'
  const l2 = 'sc-primary-l2-variables'
  const l3 = 'sc-primary-l3-count-items'
  const l4a = 'sc-primary-l4a-beginner'
  const l4b = 'sc-primary-l4b-fast'
  const l5 = 'sc-primary-l5-checkpoint'
  const l5c = 'sc-primary-l5c-review'
  const l6 = 'sc-primary-l6-bonus'
  const l7 = 'sc-primary-l7-capstone'

  saveLessonGraph(
    db,
    courseId,
    [
      node(l1, 'Welcome', { completionKind: 'view' }),
      node(l2, 'Variables', { completionKind: 'view' }),
      node(l3, 'Count the items (code task)', { completionKind: 'code-task', tutorRulesRef: l3OverrideRulesRef }),
      node(l4a, 'Beginner: step by step', { completionKind: 'view', trackName: 'Beginner', trackColor: '#5aa9e6' }),
      node(l4b, 'Fast-track: challenge', { completionKind: 'view', trackName: 'Fast-track', trackColor: '#e4572e' }),
      node(l5, 'Checkpoint', { completionKind: 'view', joinType: 'or' }),
      node(l5c, 'Review', { completionKind: 'view' }),
      node(l6, 'Bonus: deep dive', { completionKind: 'view', optional: true }),
      node(l7, 'Capstone quiz', { completionKind: 'quiz', joinType: 'and' })
    ],
    [
      edge(l1, l2),
      edge(l2, l3),
      edge(l3, l4a),
      edge(l3, l4b),
      edge(l4a, l5),
      edge(l4b, l5),
      edge(l3, l5c),
      edge(l5, l6),
      edge(l5, l7),
      edge(l5c, l7)
    ]
  )

  // L1 — AI-draft-assist-attributed content (M6-12 AC #10's integration
  // point): generated once during seed authoring via
  // `lesson-content:generate-from-description`, then reviewed and committed
  // here as plain content, per the handoff ("you can generate it once
  // during seed authoring and commit the resulting content — it doesn't
  // need to call the AI generator live at app-startup/seed-time").
  saveWelcome(db)
  saveLessonBlocks(db, l2, [
    { kind: 'text', textBody: 'A variable is a named place to store a value. In most languages you write something like `count = 0` to create one.' }
  ])
  saveCountTaskBrief(db)
  saveLessonBlocks(db, l4a, [
    { kind: 'text', textBody: "You're on the Beginner track. Here's the step-by-step version of what comes next." }
  ])
  saveLessonBlocks(db, l4b, [
    { kind: 'text', textBody: "You're on the Fast-track. Here's a quicker, denser version of the same material." }
  ])
  saveLessonBlocks(db, l5, [
    { kind: 'text', textBody: 'Both tracks converge here — whichever path you took, you\'re caught up.' }
  ])
  saveLessonBlocks(db, l5c, [
    { kind: 'text', textBody: 'A short review, independent of which track you chose.' }
  ])
  saveLessonBlocks(db, l6, [
    { kind: 'text', textBody: "Optional bonus material — skip it any time, it won't block anything later in the course." }
  ])
  saveLessonBlocks(db, l7, [
    {
      kind: 'quiz',
      questions: [
        {
          questionType: 'multiple-choice',
          prompt: 'What does a loop let you do?',
          options: [
            { id: 'a', text: 'Run the same code repeatedly' },
            { id: 'b', text: 'Delete a variable' }
          ],
          correctOptionId: 'a'
        },
        {
          questionType: 'open-ended',
          prompt: 'In your own words, why would an AND-join and an OR-join behave differently?',
          expectedAnswer: 'An AND-join needs every incoming prerequisite done; an OR-join needs only one.'
        }
      ]
    }
  ])

  // L3's multi-stage code task (grill decision #31) — two ordered, gated
  // stages, each its own real {starting files + acceptance check + hints}.
  // Trivial `node -e` checks (same convention `code-task-execution-service.test.ts`
  // already uses for a real-but-fast worktree run) rather than a real test
  // framework, since this course exists to prove the SYSTEM, not to teach a
  // specific testing tool.
  seedCountTask(db, stagesRootDir)

  setCourseDefaultTutorRulesRef(db, courseId, defaultTutorRulesRef)
  setCourseSource(db, courseId, 'set')
}

// ---------------------------------------------------------------------------
// Secondary starter course — exists solely to exercise `real-project` mode
// (spec AC #12 / grill decision #6's second environment option), which a
// single course cannot also do alongside the primary course's sandbox mode.
// Deliberately minimal — one lesson, one code-task stage — per the spec's
// Non-goal against writing deep curriculum content.
// ---------------------------------------------------------------------------

function seedRealProjectCourse(db: Database.Database): void {
  const now = Date.now()
  const courseId = REAL_PROJECT_COURSE_ID
  const lessonId = 'sc-realproject-l1-refactor'

  db.prepare(
    `INSERT INTO courses (id, title, description, version_stamp, sandbox_mode, created_at, updated_at)
     VALUES (?, 'Refactoring Your Own Project', 'Applies a small refactor to one of your own registered projects.', 'seed-v1', 'real-project', ?, ?)`
  ).run(courseId, now, now)

  saveLessonGraph(db, courseId, [node(lessonId, 'Try a real refactor', { completionKind: 'view' })], [])
  saveLessonBlocks(db, lessonId, [
    {
      kind: 'text',
      textBody:
        'This course runs against your own project instead of a disposable sandbox — pick which ' +
        'registered project to use the first time you open it.'
    }
  ])

  setCourseSandboxMode(db, courseId, 'real-project')
  setCourseSource(db, courseId, 'set')
}

// ---------------------------------------------------------------------------
// Small node/edge builders, matching `lesson-graph-service.ts`'s shape.
// ---------------------------------------------------------------------------

function node(
  id: string,
  title: string,
  opts: Partial<{
    optional: boolean
    trackName: string
    trackColor: string
    completionKind: 'code-task' | 'quiz' | 'view'
    joinType: 'and' | 'or'
    tutorRulesRef: string
  }>
): {
  id: string
  title: string
  optional: boolean
  trackName: string | null
  trackColor: string | null
  completionKind: 'code-task' | 'quiz' | 'view'
  joinType: 'and' | 'or'
  tutorRulesRef: string | null
  layoutX: number | null
  layoutY: number | null
} {
  return {
    id,
    title,
    optional: opts.optional ?? false,
    trackName: opts.trackName ?? null,
    trackColor: opts.trackColor ?? null,
    completionKind: opts.completionKind ?? 'view',
    joinType: opts.joinType ?? 'and',
    tutorRulesRef: opts.tutorRulesRef ?? null,
    layoutX: null,
    layoutY: null
  }
}

function edge(fromLessonId: string, toLessonId: string): { fromLessonId: string; toLessonId: string } {
  return { fromLessonId, toLessonId }
}
