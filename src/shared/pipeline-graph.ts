// Pure graph-model helpers shared between main and renderer: migrating a
// flat Pipeline to the graph shape, validating edges/rules, and evaluating
// rule conditions against recorded run results. No I/O here — see
// src/main/yaml/ast-service.ts for persistence and src/main/pipeline/runner.ts
// for execution.
import type {
  Edge,
  EntryPoint,
  EntryPointKind,
  GraphNode,
  Pipeline,
  PipelineStep,
  PlannerOutput,
  PlannerTask,
  Port,
  PortItem,
  PortType,
  Rule,
  RuleCondition,
  RuleGovernanceScope,
  RuleKind,
  RuleTier
} from './pipeline-types'

// ---------------------------------------------------------------------------
// Migration: flat PipelineStep[] -> graph (nodes/edges/entryPoints)
// ---------------------------------------------------------------------------

function defaultPort(id: string, minItems: number): Port {
  return { id, type: 'any', minItems, maxItems: null, allowsMixedTypes: true }
}

/**
 * Pure migration: one node per step, one edge per sequential ordering, one
 * default manual entry point targeting the first node. No field loss — each
 * node carries its original step untouched. The first node's input port gets
 * `minItems: 0` since nothing in the graph ever feeds it (only an entry
 * point's default input items might, optionally).
 */
export function migratePipelineToGraph(pipeline: Pipeline): {
  nodes: GraphNode[]
  edges: Edge[]
  entryPoints: EntryPoint[]
} {
  const nodes: GraphNode[] = pipeline.steps.map((step, index) => ({
    id: `node-${index}`,
    name: step.name,
    step,
    inputPorts: [defaultPort('in', index === 0 ? 0 : 1)],
    outputPorts: [defaultPort('out', 0)],
    rules: []
  }))

  const edges: Edge[] = []
  for (let i = 0; i < nodes.length - 1; i++) {
    edges.push({
      id: `edge-${i}`,
      sourceNodeId: nodes[i].id,
      sourcePortId: 'out',
      targetNodeId: nodes[i + 1].id,
      targetPortId: 'in'
    })
  }

  const entryPoints: EntryPoint[] =
    nodes.length > 0 ? [{ id: 'entry-manual', kind: 'manual', targetNodeId: nodes[0].id }] : []

  return { nodes, edges, entryPoints }
}

/** True once a pipeline carries graph data (post-migration or authored as a graph). */
export function isGraphShaped(pipeline: Pick<Pipeline, 'nodes'>): boolean {
  return pipeline.nodes != null
}

/** Returns the pipeline's graph, migrating from `steps` first if it isn't graph-shaped yet. */
export function ensureGraph(pipeline: Pipeline): { nodes: GraphNode[]; edges: Edge[]; entryPoints: EntryPoint[] } {
  if (pipeline.nodes != null) {
    return { nodes: pipeline.nodes, edges: pipeline.edges ?? [], entryPoints: pipeline.entryPoints ?? [] }
  }
  return migratePipelineToGraph(pipeline)
}

// ---------------------------------------------------------------------------
// Edge/port validation (data-layer only — builder UI enforcement is later)
// ---------------------------------------------------------------------------

/** 'any' is a wildcard compatible with every other port type. */
export function arePortTypesCompatible(a: PortType, b: PortType): boolean {
  return a === b || a === 'any' || b === 'any'
}

export class IncompatiblePortTypesError extends Error {
  constructor(edgeId: string, sourceType: PortType, targetType: PortType) {
    super(`Edge "${edgeId}" connects incompatible port types: "${sourceType}" -> "${targetType}"`)
    this.name = 'IncompatiblePortTypesError'
  }
}

/**
 * Validates every edge in a graph connects compatible port types. Throws
 * `IncompatiblePortTypesError` on the first violation. This is the data-layer
 * refusal the M1-03 acceptance criteria call for; the builder UI's own
 * edit-time refusal is a separate, later ticket.
 */
export function validateGraphEdges(nodes: GraphNode[], edges: Edge[]): void {
  const nodesById = new Map(nodes.map((n) => [n.id, n]))
  for (const edge of edges) {
    const sourceNode = nodesById.get(edge.sourceNodeId)
    const targetNode = nodesById.get(edge.targetNodeId)
    const sourcePort = sourceNode?.outputPorts.find((p) => p.id === edge.sourcePortId)
    const targetPort = targetNode?.inputPorts.find((p) => p.id === edge.targetPortId)
    if (sourcePort == null || targetPort == null) continue
    if (!arePortTypesCompatible(sourcePort.type, targetPort.type)) {
      throw new IncompatiblePortTypesError(edge.id, sourcePort.type, targetPort.type)
    }
  }
}

// ---------------------------------------------------------------------------
// Rule validation
// ---------------------------------------------------------------------------

/**
 * Returns validation errors for a rule, empty when valid. A loop rule with
 * no iteration limit is invalid — it must be rejected at authoring time
 * (can't be saved or run).
 */
export function validateRule(rule: Rule): string[] {
  const errors: string[] = []
  if (rule.kind === 'loop' && (rule.maxIterations == null || rule.maxIterations < 1)) {
    errors.push(`Loop rule "${rule.id}" must have a positive maxIterations (iteration limit is mandatory)`)
  }
  if (rule.kind === 'branch' && rule.thenEdgeId == null && rule.elseEdgeId == null) {
    errors.push(`Branch rule "${rule.id}" must declare at least one of thenEdgeId/elseEdgeId`)
  }
  if (rule.kind === 'fallback' && rule.fallbackEdgeId == null) {
    errors.push(`Fallback rule "${rule.id}" must declare fallbackEdgeId`)
  }
  return errors
}

export function validateGraphRules(nodes: GraphNode[]): string[] {
  return nodes.flatMap((n) => n.rules.flatMap(validateRule))
}

// ---------------------------------------------------------------------------
// Recorded-result rule evaluation
// ---------------------------------------------------------------------------

// What a rule condition is allowed to read — always something the run
// itself produced, never an agent's own claim about what it did.
//
// M3-03b: `producedBy` says whether the work this result describes was
// actually carried out by the agent or by the developer directly (via a
// manual-takeover's new 'human-resolved' resolution, see runner.ts) — the
// signal a rule's `governanceScope` checks against. Optional, defaulting to
// 'agent' wherever omitted: every pre-existing construction site in this
// codebase (a normal step's own check/failure result, a skipped/approved
// manual-takeover, a judgment-call override) keeps meaning exactly what it
// always has without being touched, and only the new human-resolved path
// sets it to 'human' explicitly.
export type RecordedResult =
  | { kind: 'grade'; grades: Array<{ dimension: string; grade: string }>; producedBy?: 'agent' | 'human' }
  | { kind: 'exit-code'; code: number; producedBy?: 'agent' | 'human' }
  | { kind: 'check'; passed: boolean; producedBy?: 'agent' | 'human' }
  | { kind: 'failure'; producedBy?: 'agent' | 'human' }

/**
 * Letter-grade comparison shared with the existing grading engine's
 * `isGradeBelow` semantics (A best .. F worst). Duplicated here as a tiny
 * pure comparator so this module has no dependency on the game/grading
 * engine; callers that already have `isGradeBelow` (e.g. the runner) may use
 * either — they agree on ordering.
 */
const GRADE_ORDER = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F']

function gradeRank(grade: string): number {
  const idx = GRADE_ORDER.indexOf(grade)
  return idx === -1 ? GRADE_ORDER.length : idx
}

export function isGradeBelowThreshold(grade: string, threshold: string): boolean {
  return gradeRank(grade) > gradeRank(threshold)
}

/** Evaluates a branch/loop condition against a recorded result. Pure. */
export function evaluateCondition(condition: RuleCondition, result: RecordedResult): boolean {
  if (condition.source === 'grade') {
    if (result.kind !== 'grade') return false
    const match = result.grades.find((g) => g.dimension === condition.dimension)
    return match != null && condition.threshold != null && isGradeBelowThreshold(match.grade, condition.threshold)
  }
  if (condition.source === 'exit-code') {
    return result.kind === 'exit-code' && result.code === (condition.expectedExitCode ?? 0)
  }
  if (condition.source === 'check') {
    // A recorded run failure (the node's own execution threw) counts as a
    // failed check too — both are "the run didn't make it", neither is an
    // agent's own claim about what happened.
    if (result.kind === 'check') return !result.passed
    return result.kind === 'failure'
  }
  return false
}

/** True only for a recorded run failure (an exception) or a failed check — never a claim. */
export function isRecordedFailure(result: RecordedResult): boolean {
  return result.kind === 'failure' || (result.kind === 'check' && !result.passed)
}

// ---------------------------------------------------------------------------
// Flattening a graph back to a flat step list — used by the AST layer to keep
// the pre-existing flat-step builder UI working against a graph-shaped
// pipeline without that UI needing to understand the graph. Correct whenever
// the graph is (or remains) a simple chain, which is all the current builder
// UI can author; a graph with real branching/rules still flattens (node
// order), it's just not what that UI can usefully edit yet — that's M1-09.
// ---------------------------------------------------------------------------

export function flattenGraphToSteps(nodes: GraphNode[]): PipelineStep[] {
  return nodes.map((n) => n.step)
}

// ---------------------------------------------------------------------------
// Decoding raw (already-plain-JS, e.g. via yaml's `doc.toJS()`) objects into
// graph types. Pure, defensive — never throws on malformed input, mirrors the
// existing `stepToPlain`/`parseStep` style of "never crash, drop what's
// unreadable". Shared by ast-service.ts (builder AST) and parser.ts
// (execution config) so there is exactly one decode path for the graph shape.
// ---------------------------------------------------------------------------

function isRecord(v: unknown): v is Record<string, unknown> {
  return v != null && typeof v === 'object' && !Array.isArray(v)
}

function str(obj: Record<string, unknown>, key: string): string {
  const val = obj[key]
  return typeof val === 'string' ? val : ''
}

function optStr(obj: Record<string, unknown>, key: string): string | undefined {
  const val = obj[key]
  return typeof val === 'string' ? val : undefined
}

function optNum(obj: Record<string, unknown>, key: string): number | undefined {
  const val = obj[key]
  return typeof val === 'number' ? val : undefined
}

export function decodePort(raw: unknown): Port {
  const obj = isRecord(raw) ? raw : {}
  const maxItems = obj['maxItems']
  return {
    id: str(obj, 'id'),
    type: optStr(obj, 'type') ?? 'any',
    minItems: optNum(obj, 'minItems') ?? 1,
    maxItems: typeof maxItems === 'number' ? maxItems : null,
    allowsMixedTypes: obj['allowsMixedTypes'] === true
  }
}

export function decodeRule(raw: unknown): Rule {
  const obj = isRecord(raw) ? raw : {}
  const conditionRaw = obj['condition']
  const condition: RuleCondition | undefined = isRecord(conditionRaw)
    ? {
        source: (optStr(conditionRaw, 'source') ?? 'check') as RuleCondition['source'],
        dimension: optStr(conditionRaw, 'dimension'),
        threshold: optStr(conditionRaw, 'threshold'),
        expectedExitCode: optNum(conditionRaw, 'expectedExitCode')
      }
    : undefined

  return {
    id: str(obj, 'id'),
    kind: (optStr(obj, 'kind') ?? 'branch') as RuleKind,
    tier: (optStr(obj, 'tier') ?? 'overridable') as RuleTier,
    governanceScope: (optStr(obj, 'governanceScope') ?? 'both') as RuleGovernanceScope,
    ...(condition != null ? { condition } : {}),
    ...(optStr(obj, 'thenEdgeId') != null ? { thenEdgeId: optStr(obj, 'thenEdgeId') } : {}),
    ...(optStr(obj, 'elseEdgeId') != null ? { elseEdgeId: optStr(obj, 'elseEdgeId') } : {}),
    ...(optStr(obj, 'loopBackEdgeId') != null ? { loopBackEdgeId: optStr(obj, 'loopBackEdgeId') } : {}),
    ...(optNum(obj, 'maxIterations') != null ? { maxIterations: optNum(obj, 'maxIterations') } : {}),
    ...(optStr(obj, 'fallbackEdgeId') != null ? { fallbackEdgeId: optStr(obj, 'fallbackEdgeId') } : {})
  }
}

export function decodeNode(raw: unknown, decodeStep: (raw: unknown) => PipelineStep): GraphNode {
  const obj = isRecord(raw) ? raw : {}
  const inputPorts = Array.isArray(obj['inputPorts']) ? obj['inputPorts'].map(decodePort) : []
  const outputPorts = Array.isArray(obj['outputPorts']) ? obj['outputPorts'].map(decodePort) : []
  const rules = Array.isArray(obj['rules']) ? obj['rules'].map(decodeRule) : []
  return {
    id: str(obj, 'id'),
    name: str(obj, 'name'),
    step: decodeStep(obj['step']),
    inputPorts,
    outputPorts,
    rules
  }
}

export function decodeEdge(raw: unknown): Edge {
  const obj = isRecord(raw) ? raw : {}
  return {
    id: str(obj, 'id'),
    sourceNodeId: str(obj, 'sourceNodeId'),
    sourcePortId: str(obj, 'sourcePortId'),
    targetNodeId: str(obj, 'targetNodeId'),
    targetPortId: str(obj, 'targetPortId')
  }
}

function decodePortItem(raw: unknown): PortItem {
  const obj = isRecord(raw) ? raw : {}
  return { type: optStr(obj, 'type') ?? 'any', value: obj['value'] }
}

// ---------------------------------------------------------------------------
// Planner structured output (M2-09) — decode/validate a planner step's
// `PlannerOutput` (see pipeline-types.ts). Pure, same defensive
// never-throws-on-malformed-input style as the decode* functions above.
// ---------------------------------------------------------------------------

export function decodePlannerTask(raw: unknown): PlannerTask {
  const obj = isRecord(raw) ? raw : {}
  const dependsOnRaw = obj['dependsOn']
  const dependsOn = Array.isArray(dependsOnRaw)
    ? dependsOnRaw.filter((d): d is string => typeof d === 'string')
    : []
  return { name: str(obj, 'name'), dependsOn }
}

export function decodePlannerOutput(raw: unknown): PlannerOutput {
  const obj = isRecord(raw) ? raw : {}
  const tasksRaw = obj['tasks']
  const tasks = Array.isArray(tasksRaw) ? tasksRaw.map(decodePlannerTask) : []
  return { tasks }
}

/**
 * Validates a planner's structured task list: at least one task, every task
 * has a non-empty unique `name`, every `dependsOn` entry names another task
 * actually present in the list (a field reference, never a substring scan
 * over free text), and the dependency graph has no cycle (an uncyclable
 * `dependsOn` graph can never be scheduled — see runner.ts's
 * `dispatchPlannerOrderedRuns`, which assumes acyclic input). Returns
 * validation errors, empty when valid. Pure, no I/O.
 */
export function validatePlannerOutput(output: PlannerOutput): string[] {
  const errors: string[] = []
  if (output.tasks.length === 0) {
    return ['Planner output must declare at least one task']
  }

  const names = new Set<string>()
  for (const task of output.tasks) {
    if (task.name === '') errors.push('Planner task missing a name')
    else if (names.has(task.name)) errors.push(`Duplicate planner task name "${task.name}"`)
    names.add(task.name)
  }
  for (const task of output.tasks) {
    for (const dep of task.dependsOn) {
      if (!names.has(dep)) {
        errors.push(`Planner task "${task.name}" dependsOn unknown task "${dep}"`)
      }
    }
  }
  if (errors.length > 0) return errors

  // Cycle detection via DFS three-coloring: WHITE (unvisited), GRAY (on the
  // current recursion path), BLACK (fully processed). A GRAY node reached
  // again is a cycle.
  const WHITE = 0
  const GRAY = 1
  const BLACK = 2
  const color = new Map<string, number>(output.tasks.map((t) => [t.name, WHITE]))
  const byName = new Map(output.tasks.map((t) => [t.name, t]))

  function hasNoCycleFrom(name: string): boolean {
    color.set(name, GRAY)
    for (const dep of byName.get(name)?.dependsOn ?? []) {
      const depColor = color.get(dep)
      if (depColor === GRAY) return false
      if (depColor === WHITE && !hasNoCycleFrom(dep)) return false
    }
    color.set(name, BLACK)
    return true
  }

  for (const task of output.tasks) {
    if (color.get(task.name) === WHITE && !hasNoCycleFrom(task.name)) {
      errors.push('Planner task dependency graph contains a cycle')
      break
    }
  }
  return errors
}

export function decodeEntryPoint(raw: unknown): EntryPoint {
  const obj = isRecord(raw) ? raw : {}
  const defaultInputItems = Array.isArray(obj['defaultInputItems'])
    ? obj['defaultInputItems'].map(decodePortItem)
    : undefined
  return {
    id: str(obj, 'id'),
    kind: (optStr(obj, 'kind') ?? 'manual') as EntryPointKind,
    targetNodeId: str(obj, 'targetNodeId'),
    ...(optStr(obj, 'targetPortId') != null ? { targetPortId: optStr(obj, 'targetPortId') } : {}),
    ...(defaultInputItems != null ? { defaultInputItems } : {})
  }
}
