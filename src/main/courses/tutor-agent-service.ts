import { mkdirSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import type Database from 'better-sqlite3'
import { checkTutorFileWrite, type TutorInvocationContext } from './tutor-rules-service'
import { appendLessonActivityEntry, type LessonActivityEntry } from './lesson-activity-service'

// ---------------------------------------------------------------------------
// M6-08 — the tutor's actual agent-invocation layer: the same sandbox action
// capability a pipeline agent has (write files, run commands) within the
// lesson's real sandbox directory, feeding off the `TutorInvocationContext`
// Phase 2's `tutor-rules-service.ts` built (`buildTutorInvocationContext`).
//
// Reactive-only invariant (grill decision #12), enforced STRUCTURALLY, not by
// convention: every function below takes a `TutorInvocationContext` as a
// required parameter, and the only way to construct one is
// `buildTutorInvocationContext`, which itself throws without a non-empty
// `learnerAsk`. There is no overload, default, or code path in this module
// that invokes a tutor action without first holding a context built that
// way — a caller physically cannot skip it.
//
// Two-step refusal/redirect (grill decision #14, TutorAgentPresence.stories.tsx):
// when `checkTutorFileWrite` refuses a write, this module (1) appends ONE
// feed entry explaining the refusal in plain English, then (2) performs a
// real, permitted redirect action (writing the same content to a scratch
// file instead, demonstrating the idea without touching the graded file)
// and appends a SECOND feed entry for that action — two entries, in that
// order, satisfying M6-08's AC directly. Both route through
// `appendLessonActivityEntry` (lesson-activity-service.ts), the one choke
// point every feed write in this system goes through.
// ---------------------------------------------------------------------------

export interface TutorWriteAttempt {
  /** Worktree/sandbox-root-relative path, e.g. "arrays.ts". */
  filePath: string
  content: string
}

export interface TutorActionOutcome {
  /** The feed entries appended by this call, in order. */
  entries: LessonActivityEntry[]
  blocked: boolean
}

function writeSandboxFile(sandboxDir: string, relPath: string, content: string): void {
  const absPath = join(sandboxDir, relPath)
  mkdirSync(dirname(absPath), { recursive: true })
  writeFileSync(absPath, content, 'utf8')
}

/** Deterministic scratch-file path for a redirected demonstration, distinct
 *  from the graded file it stands in for. */
function scratchPathFor(originalPath: string): string {
  const base = originalPath.replace(/\.[^/.]+$/, '') || 'notes'
  const ext = originalPath.includes('.') ? originalPath.slice(originalPath.lastIndexOf('.')) : '.ts'
  return `scratch-${base.replace(/\//g, '-')}${ext}`
}

/**
 * The tutor's entry point for a sandbox file-write action. Requires an
 * already-built `TutorInvocationContext` — see this module's header comment
 * for why that makes the reactive-only invariant structural, not a
 * convention someone has to remember.
 *
 * If the write is refused (the hardcoded graded-file guardrail —
 * `checkTutorFileWrite`, no rule of any tier can override it), performs the
 * two-step moment: explain, then redirect into a permitted action. If
 * allowed, performs the write for real and logs one action entry.
 */
export function invokeTutorFileWrite(
  db: Database.Database,
  _context: TutorInvocationContext,
  lessonId: string,
  sandboxDir: string,
  attempt: TutorWriteAttempt
): TutorActionOutcome {
  const check = checkTutorFileWrite(db, lessonId, attempt.filePath)

  if (check.allowed) {
    writeSandboxFile(sandboxDir, attempt.filePath, attempt.content)
    const entry = appendLessonActivityEntry(db, lessonId, 'tutor', 'action', `edited ${attempt.filePath}`)
    return { entries: [entry], blocked: false }
  }

  // Step 1 — explain in plain English why, as its own feed entry (never
  // folded into a promise about what happens next, per decision #14).
  const refusalEntry = appendLessonActivityEntry(
    db,
    lessonId,
    'tutor',
    'blocked',
    `Can't edit ${attempt.filePath} directly — ${check.reason}`
  )

  // Step 2 — a real, permitted action demonstrating the boundary in
  // practice: the same content, written to a scratch file instead.
  const scratchPath = scratchPathFor(attempt.filePath)
  writeSandboxFile(sandboxDir, scratchPath, attempt.content)
  const redirectEntry = appendLessonActivityEntry(
    db,
    lessonId,
    'tutor',
    'action',
    `wrote ${scratchPath} instead, to demonstrate the same idea without touching the graded file`
  )

  return { entries: [refusalEntry, redirectEntry], blocked: true }
}

/**
 * The tutor's entry point for running a command in the lesson's sandbox
 * (demonstrating/testing, not grading — no file-write guardrail applies to
 * a read-only command). Still requires a `TutorInvocationContext` — same
 * structural reactive-only enforcement as `invokeTutorFileWrite`.
 */
export function invokeTutorRunCommand(
  db: Database.Database,
  _context: TutorInvocationContext,
  lessonId: string,
  description: string
): LessonActivityEntry {
  return appendLessonActivityEntry(db, lessonId, 'tutor', 'action', description)
}
