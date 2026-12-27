// Plain-English rule authoring (M1-05): turns a developer's sentence into an
// instruction (merged into the node's agent prompt) plus either a concrete
// enforced check or an explicit judgment-call routing. Pattern-matching only
// — no LLM call, consistent with how this app's other "writing assistant" /
// "builder assistant" concepts are scoped for now (see docs/VISION.md).
//
// Pure functions: given a sentence (+ node context), produce a draft; given
// an approved draft (+ the node it's attached to), produce a real
// `Rule`-shaped object ready to append to that node's `rules`. No I/O here —
// see src/main/ipc/handlers.ts for the IPC wiring and
// src/main/yaml/ast-service.ts for persistence.
import type {
  DraftCheck,
  Edge,
  GraphNode,
  HumanGateStep,
  InvokeModelStep,
  PipelineStep,
  Rule,
  RuleDraft
} from '@shared/pipeline-types'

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

// ---------------------------------------------------------------------------
// Building the real `Rule` from an approved draft — the "save" half. Fills
// in the `id` and whatever edge-wiring a concrete check's kind needs, from
// the node's actual outbound edges. Still pure: takes the node/edges it
// needs rather than reaching into any service.
// ---------------------------------------------------------------------------

export class UnroutableCheckError extends Error {
  constructor(nodeId: string) {
    super(
      `Cannot save an enforced check on node "${nodeId}": it has no outbound edge to route a failure to. ` +
        `Add an edge from this node first, or save this as a judgment call instead.`
    )
    this.name = 'UnroutableCheckError'
  }
}

/**
 * Builds a real `Rule` from an approved draft, ready to append to
 * `node.rules`. When `check` is null, produces the explicit judgment-call
 * marker (never a silent no-op). When `check` is a concrete fallback check,
 * wires `fallbackEdgeId` to the node's first outbound edge — the only edge a
 * flat/chain-migrated node has today; multi-edge branch wiring is the
 * visual builder's job (M1-09), not this ticket's.
 *
 * Throws `UnroutableCheckError` if a concrete check's node has no outbound
 * edge to route a failure to, rather than saving an invalid rule (would be
 * rejected by `validateRule` anyway) or silently dropping the check.
 */
export function buildRuleFromDraft(check: DraftCheck | null, node: GraphNode, outboundEdges: Edge[]): Rule {
  const id = crypto.randomUUID()

  if (check == null) {
    return {
      id,
      kind: 'judgment-call',
      tier: 'overridable',
      governanceScope: 'both'
    }
  }

  const fallbackEdge = outboundEdges.find((e) => e.sourceNodeId === node.id)
  if (fallbackEdge == null) {
    throw new UnroutableCheckError(node.id)
  }

  return {
    id,
    kind: check.kind,
    tier: check.tier,
    governanceScope: check.governanceScope,
    condition: check.condition,
    fallbackEdgeId: fallbackEdge.id
  }
}

// ---------------------------------------------------------------------------
// Merging the instruction text into the node's agent prompt — a straightforward
// append, not an LLM rewrite. Only step kinds that actually carry a prompt
// field get one; other step kinds are returned unchanged (the instruction is
// still enforced via the saved `Rule`, it just has nowhere to be read aloud
// to an agent for those step kinds).
// ---------------------------------------------------------------------------

function appendText(existing: string | undefined, addition: string): string {
  return existing != null && existing.length > 0 ? `${existing}\n${addition}` : addition
}

export function mergeInstructionIntoStep(step: PipelineStep, instructionText: string): PipelineStep {
  // Explicit casts rather than relying on discriminated-union narrowing:
  // `UnknownStep.type` is `string` (not a literal), which keeps TS from
  // narrowing this union on `step.type === ...` alone.
  if (step.type === 'invoke-model') {
    const invokeStep = step as InvokeModelStep
    return { ...invokeStep, system_prompt: appendText(invokeStep.system_prompt, instructionText) }
  }
  if (step.type === 'human-gate') {
    const gateStep = step as HumanGateStep
    return { ...gateStep, prompt: appendText(gateStep.prompt, instructionText) }
  }
  return step
}
