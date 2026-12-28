// Plain-English rule authoring (M1-05): turns a developer's sentence into
// either a concrete enforced check or an explicit judgment-call routing.
// Pattern-matching only — no LLM call, consistent with how this app's other
// "writing assistant" / "builder assistant" concepts are scoped for now (see
// docs/VISION.md). Pure. The rule editor shows the result before anything is
// saved, and src/shared/pipeline-rules.ts makes the rule.
import type { RuleDraft } from '@shared/pipeline-types'

export interface RuleDraftContext {
  /** The node this rule would attach to — informs nothing about the verdict today (pattern
   *  matching reads the sentence only), but is accepted so future, more context-aware
   *  classification has somewhere to grow without a contract change. */
  nodeId: string
}

// ---------------------------------------------------------------------------
// Classification — pattern matching over the sentence, in priority order:
// grading-rubric mention > test-pass mention > static-analysis mention >
// else judgment call. Each branch returns its own human-readable reasoning
// so the developer can see *why*, not just the verdict.
// ---------------------------------------------------------------------------

// Not a trailing `\b` after the optional +/- : "B-" followed by whitespace
// has no word-boundary between "-" and " " (both non-word chars), which
// would otherwise make the regex backtrack to the shorter "B" match.
const GRADE_LETTER = /\b([A-F][+-]?)(?!\w)/
const GRADE_KEYWORDS = /\b(grade|graded|grading|score|scored|rubric)\b/i
const TEST_KEYWORDS = /\b(tests?|test suite|unit tests?|pytest|jest|vitest|spec suite)\b/i
const PASS_KEYWORDS = /\b(pass(es|ing)?|succeed(s)?|green|exit code 0|exit code zero|non-?zero exit)\b/i
const STATIC_ANALYSIS_KEYWORDS = /\b(lint(er|ing)?|eslint|static analysis|type[- ]?check(ing|er)?|type errors?|compile(r)? warnings?|no warnings?)\b/i

// A handful of named grading dimensions the rest of the app already grades
// against (see src/main/game/grading-engine.ts) — used only to make the
// derived condition's `dimension` a little more specific than a generic
// default when the sentence names one explicitly.
const KNOWN_DIMENSIONS = ['quality', 'security', 'readability', 'performance', 'maintainability', 'test coverage', 'coverage']

function findDimension(sentence: string): string {
  const lower = sentence.toLowerCase()
  for (const dim of KNOWN_DIMENSIONS) {
    if (lower.includes(dim)) return dim === 'test coverage' ? 'coverage' : dim
  }
  return 'overall'
}

/**
 * Classifies a plain-English sentence into a draft rule. Pure — same input
 * always produces the same output. Never throws; an unrecognized sentence
 * simply routes to a judgment call (`check: null`), never a fabricated
 * check.
 */
export function classifyRuleText(sentence: string, _context: RuleDraftContext): RuleDraft {
  const instructionText = sentence.trim()

  const gradeMatch = GRADE_KEYWORDS.test(instructionText) ? instructionText.match(GRADE_LETTER) : null
  if (gradeMatch != null) {
    const threshold = gradeMatch[1].toUpperCase()
    const dimension = findDimension(instructionText)
    return {
      instructionText,
      check: {
        kind: 'fallback',
        tier: 'overridable',
        governanceScope: 'both',
        condition: { source: 'grade', dimension, threshold }
      },
      reasoning:
        `Matched a grading-rubric mention ("${GRADE_KEYWORDS.exec(instructionText)?.[0]}") with threshold ` +
        `"${threshold}" for dimension "${dimension}" — mapped to a grade-threshold check (fails below ${threshold}).`
    }
  }

  if (TEST_KEYWORDS.test(instructionText) && PASS_KEYWORDS.test(instructionText)) {
    return {
      instructionText,
      check: {
        kind: 'fallback',
        tier: 'overridable',
        governanceScope: 'both',
        condition: { source: 'exit-code', expectedExitCode: 0 }
      },
      reasoning:
        `Matched test-related keyword(s) ("${TEST_KEYWORDS.exec(instructionText)?.[0]}") together with a ` +
        `pass/succeed keyword ("${PASS_KEYWORDS.exec(instructionText)?.[0]}") — mapped to a run-tests exit-code ` +
        `check (fails on a non-zero exit code).`
    }
  }

  if (STATIC_ANALYSIS_KEYWORDS.test(instructionText)) {
    return {
      instructionText,
      check: {
        kind: 'fallback',
        tier: 'overridable',
        governanceScope: 'both',
        condition: { source: 'check' }
      },
      reasoning:
        `Matched a static-analysis keyword ("${STATIC_ANALYSIS_KEYWORDS.exec(instructionText)?.[0]}") — mapped ` +
        `to a generic pass/fail check (fails when the recorded run reports a failed check).`
    }
  }

  return {
    instructionText,
    check: null,
    reasoning:
      'No enforceable check mechanism matched (no test/lint/grade keywords found in the sentence) — this reads ' +
      'as a subjective or judgment-based instruction, so it routes to a judgment call: a human reviewer must ' +
      'evaluate it rather than the system fabricating a check for it.'
  }
}
