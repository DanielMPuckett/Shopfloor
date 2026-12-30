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
  InvokeModelStep,
  Pipeline,
  PipelineData,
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
import { canBeText } from './item-types'
import { secretProblems } from './vault'
import { findTool, joinPorts, SHARED_TYPE, toolAccessProblem, toolCall, toolCallProblems, toolPorts } from './tools'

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
export type RecordedResult = (
  | { kind: 'grade'; grades: Array<{ dimension: string; grade: string }> }
  | { kind: 'check'; passed: boolean }
  | { kind: 'failure' }
) & {
  producedBy?: 'agent' | 'human'
  /** How the step's command ended. Null when it never got to exit, undefined when the step runs no command. */
  exitCode?: number | null
}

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

/**
 * Whether a recorded result is what a condition watches for: a grade below the
 * threshold, another exit code than the expected one, or a failed check. Pure.
 */
export function evaluateCondition(condition: RuleCondition, result: RecordedResult): boolean {
  if (condition.source === 'grade') {
    if (result.kind !== 'grade') return false
    const match = result.grades.find((g) => g.dimension === condition.dimension)
    return match != null && condition.threshold != null && isGradeBelowThreshold(match.grade, condition.threshold)
  }
  if (condition.source === 'exit-code') {
    if (result.exitCode === undefined) return isRecordedFailure(result)
    return result.exitCode !== (condition.expectedExitCode ?? 0)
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
// Editing. The graph is what gets saved and run, so every edit is made to the
// graph, and the step list is derived from it.
// ---------------------------------------------------------------------------

/** The pipeline with its graph filled in, and `steps` matching it. */
export function withGraph(pipeline: PipelineData): PipelineData {
  const graph = ensureGraph(pipeline)
  return { ...graph, steps: flattenGraphToSteps(graph.nodes) }
}

export function unusedId(prefix: string, taken: Array<{ id: string }>): string {
  const ids = new Set(taken.map((t) => t.id))
  let i = taken.length
  while (ids.has(`${prefix}-${i}`)) i++
  return `${prefix}-${i}`
}

/** Runs tell steps apart by name, so two steps can't share one. */
function unusedStepName(name: string, nodes: GraphNode[]): string {
  const names = new Set(nodes.map((n) => n.step.name))
  if (!names.has(name)) return name
  let i = 2
  while (names.has(`${name}-${i}`)) i++
  return `${name}-${i}`
}

function ruleEdgeIds(rules: Rule[]): Set<string> {
  return new Set(
    rules.flatMap((r) => [r.thenEdgeId, r.elseEdgeId, r.loopBackEdgeId, r.fallbackEdgeId]).filter((id) => id != null)
  )
}

/** Edges that only a loop rule follows. They point back, so they are not part of the normal way through. */
export function loopBackEdgeIds(nodes: GraphNode[]): Set<string> {
  return new Set(
    nodes.flatMap((n) => n.rules.filter((r) => r.kind === 'loop').map((r) => r.loopBackEdgeId)).filter((id) => id != null)
  )
}

/** The step and every step that comes after it. */
export function reachableFrom(nodeId: string, edges: Edge[], back: Set<string>): Set<string> {
  const reached = new Set([nodeId])
  for (const id of reached) {
    for (const e of edges) if (e.sourceNodeId === id && !back.has(e.id)) reached.add(e.targetNodeId)
  }
  return reached
}

export interface StepPlacement {
  /** 'after' puts it between a step and what follows; 'beside' runs it at the same time as that step. */
  where: 'after' | 'beside'
  nodeId: string
  /** The ports that join it to the step it comes after. Left out, Shopfloor picks them. */
  join?: { from: string; to: string }
}

/** The ports a new step starts with: a tool's own, or else one of each that takes anything. */
export function newStepPorts(step: PipelineStep, minItems = 0): Pick<GraphNode, 'inputPorts' | 'outputPorts'> {
  const tool = findTool(toolCall(step)?.tool ?? '')
  return tool != null ? toolPorts(tool) : { inputPorts: [defaultPort('in', minItems)], outputPorts: [defaultPort('out', 0)] }
}

/**
 * Whether joining these ports means asking an agent for an item. An agent's
 * reply is only text, but it returns the types of its typed outputs (ADR-015).
 */
export function asksAgentFor(step: PipelineStep, from: Port, to: Port): boolean {
  return step.type === 'invoke-model' && from.type === 'any' && to.type !== SHARED_TYPE && !canBeText(to.type)
}

/** Adds a step and joins it to its neighbours. Without a placement it follows the last step. */
export function insertStep(
  pipeline: PipelineData,
  step: PipelineStep,
  placement?: StepPlacement
): { pipeline: PipelineData; nodeId: string } {
  const { nodes, edges, entryPoints } = ensureGraph(pipeline)
  const anchor = nodes.find((n) => n.id === placement?.nodeId) ?? nodes.at(-1)
  const name = unusedStepName(step.name, nodes)
  const id = unusedId('node', nodes)
  const make = (minItems: number): GraphNode => ({
    id,
    name,
    step: { ...step, name },
    ...newStepPorts(step, minItems),
    rules: []
  })

  if (anchor == null) {
    const start: EntryPoint = { id: 'entry-manual', kind: 'manual', targetNodeId: id }
    return {
      nodeId: id,
      pipeline: withGraph({
        steps: [],
        nodes: [make(0)],
        edges: [],
        entryPoints: entryPoints.length > 0 ? entryPoints : [start]
      })
    }
  }

  // Connections that a rule decides about stay as they are. Only plain ones are rerouted or copied.
  const ruled = ruleEdgeIds(nodes.flatMap((n) => n.rules))
  const onward = edges.filter((e) => e.sourceNodeId === anchor.id && !ruled.has(e.id))
  const nextEdges = [...edges]
  const add = (edge: Omit<Edge, 'id'>): void => {
    nextEdges.push({ id: unusedId('edge', nextEdges), ...edge })
  }

  /** The new step's output that suits an input it takes over. */
  const outputFor = (e: Edge): string | undefined => {
    const target = nodes.find((n) => n.id === e.targetNodeId)
    const port = target?.inputPorts.find((p) => p.id === e.targetPortId)
    return port != null ? joinPorts(node, { inputPorts: [port] })?.from.id : undefined
  }

  let node: GraphNode
  let before = anchor
  if (placement?.where === 'beside') {
    const inward = edges.filter((e) => e.targetNodeId === anchor.id && !ruled.has(e.id))
    node = make(inward.length > 0 ? 1 : 0)
    for (const e of inward) {
      const from = nodes.find((n) => n.id === e.sourceNodeId)?.outputPorts.find((p) => p.id === e.sourcePortId)
      const to = from != null ? joinPorts({ outputPorts: [from] }, node)?.to : undefined
      if (to != null) add({ sourceNodeId: e.sourceNodeId, sourcePortId: e.sourcePortId, targetNodeId: id, targetPortId: to.id })
    }
    for (const e of onward) {
      const from = outputFor(e)
      if (from != null) add({ sourceNodeId: id, sourcePortId: from, targetNodeId: e.targetNodeId, targetPortId: e.targetPortId })
    }
  } else {
    node = make(1)
    const usual = anchor.outputPorts.filter((p) => p.id === onward[0]?.sourcePortId)
    const best = (usual.length > 0 ? joinPorts({ outputPorts: usual }, node) : null) ?? joinPorts(anchor, node)
    const join = placement?.join ?? (best != null ? { from: best.from.id, to: best.to.id } : null)
    if (join == null) node = make(0)
    else {
      for (const e of onward) {
        const from = outputFor(e)
        const i = nextEdges.findIndex((other) => other.id === e.id)
        // The step that needs something this one can't make still gets it from the step before
        if (from != null) nextEdges[i] = { ...e, sourceNodeId: id, sourcePortId: from }
      }
      const from = anchor.outputPorts.find((p) => p.id === join.from)
      const to = node.inputPorts.find((p) => p.id === join.to)
      let sourcePortId = join.from
      if (from != null && to != null && asksAgentFor(anchor.step, from, to)) {
        sourcePortId = `out-${to.type}`
        if (!anchor.outputPorts.some((p) => p.id === sourcePortId)) {
          const asked: Port = { ...defaultPort(sourcePortId, 0), type: to.type, allowsMixedTypes: false }
          before = { ...anchor, outputPorts: [...anchor.outputPorts, asked] }
        }
      }
      add({ sourceNodeId: anchor.id, sourcePortId, targetNodeId: id, targetPortId: join.to })
    }
  }

  const at = nodes.indexOf(anchor) + 1
  return {
    nodeId: id,
    pipeline: withGraph({
      steps: [],
      nodes: [...nodes.slice(0, at - 1), before, node, ...nodes.slice(at)],
      edges: nextEdges,
      entryPoints
    })
  }
}

/** Changes a step's settings. Its connections, ports and rules stay. */
export function replaceStep(pipeline: PipelineData, nodeId: string, step: PipelineStep): PipelineData {
  const graph = ensureGraph(pipeline)
  return withGraph({
    steps: [],
    ...graph,
    nodes: graph.nodes.map((n) => {
      if (n.id !== nodeId) return n
      return { ...n, step, name: n.name === n.step.name ? step.name : n.name }
    })
  })
}

/**
 * Removes a step and joins the steps before it to the steps after it. Edges into
 * it are kept and pointed at the next step, so rules that name them still work.
 */
export function removeStep(pipeline: PipelineData, nodeId: string): PipelineData {
  const { nodes, edges, entryPoints } = ensureGraph(pipeline)
  const removed = nodes.find((n) => n.id === nodeId)
  if (removed == null) return withGraph(pipeline)

  // Its loops and fallbacks go with it. Only its normal way forward is kept.
  const ownRuleEdges = new Set(removed.rules.flatMap((r) => [r.loopBackEdgeId, r.fallbackEdgeId]))
  const incoming = edges.filter((e) => e.targetNodeId === removed.id && e.sourceNodeId !== removed.id)
  const onward = edges.filter(
    (e) => e.sourceNodeId === removed.id && e.targetNodeId !== removed.id && !ownRuleEdges.has(e.id)
  )
  const nextEdges = edges.filter((e) => e.sourceNodeId !== removed.id && e.targetNodeId !== removed.id)
  const nodesById = new Map(nodes.map((n) => [n.id, n]))
  const ruled = ruleEdgeIds(nodes.flatMap((n) => n.rules))
  const back = loopBackEdgeIds(nodes)

  for (const before of incoming) {
    // Another way through is left, such as a step that ran beside this one.
    const stillReached = ruled.has(before.id) ? new Set<string>() : reachableFrom(before.sourceNodeId, nextEdges, back)
    let idToKeep: string | null = before.id
    for (const after of onward) {
      const source = nodesById.get(before.sourceNodeId)
      const target = nodesById.get(after.targetNodeId)
      const from = source?.outputPorts.find((p) => p.id === before.sourcePortId)
      const to = target?.inputPorts.find((p) => p.id === after.targetPortId)
      let ports = { from: before.sourcePortId, to: after.targetPortId }
      if (source != null && target != null && from != null && to != null && !arePortTypesCompatible(from.type, to.type)) {
        // The removed step turned one type into another. What is left may still share one, such as the task.
        const other = joinPorts(source, target)
        if (other == null || !arePortTypesCompatible(other.from.type, other.to.type)) continue
        ports = { from: other.from.id, to: other.to.id }
      }
      const alreadyJoined = nextEdges.some(
        (e) =>
          e.sourceNodeId === before.sourceNodeId &&
          e.sourcePortId === ports.from &&
          e.targetNodeId === after.targetNodeId &&
          e.targetPortId === ports.to
      )
      if (
        alreadyJoined ||
        stillReached.has(after.targetNodeId) ||
        before.sourceNodeId === after.targetNodeId
      ) {
        continue
      }
      nextEdges.push({
        id: idToKeep ?? unusedId('edge', [...edges, ...nextEdges]),
        sourceNodeId: before.sourceNodeId,
        sourcePortId: ports.from,
        targetNodeId: after.targetNodeId,
        targetPortId: ports.to
      })
      idToKeep = null
    }
  }

  const edgeIds = new Set(nextEdges.map((e) => e.id))
  const hasInput = new Set(nextEdges.map((e) => e.targetNodeId))
  const newlyFirst = new Set(onward.map((e) => e.targetNodeId).filter((id) => !hasInput.has(id)))
  const nextNodes = nodes
    .filter((n) => n.id !== removed.id)
    .map((n) => {
      const rules = n.rules.flatMap((r) => dropMissingEdges(r, edgeIds))
      // A step that nothing feeds any more must not wait for an item.
      return newlyFirst.has(n.id)
        ? { ...n, rules, inputPorts: n.inputPorts.map((p) => ({ ...p, minItems: 0 })) }
        : { ...n, rules }
    })

  const successorId = onward[0]?.targetNodeId
  return withGraph({
    steps: [],
    nodes: nextNodes,
    edges: nextEdges,
    entryPoints: entryPoints.flatMap((e) => {
      if (e.targetNodeId !== removed.id) return [e]
      return successorId == null ? [] : [{ ...e, targetNodeId: successorId, targetPortId: undefined }]
    })
  })
}

/** The rule without edges that no longer exist, or nothing if it can't work without them. */
function dropMissingEdges(rule: Rule, edgeIds: Set<string>): Rule[] {
  const next: Rule = { ...rule }
  for (const key of ['thenEdgeId', 'elseEdgeId', 'loopBackEdgeId', 'fallbackEdgeId'] as const) {
    const id = next[key]
    if (id != null && !edgeIds.has(id)) delete next[key]
  }
  if (rule.kind === 'loop' && rule.loopBackEdgeId != null && next.loopBackEdgeId == null) return []
  return validateRule(next).length > validateRule(rule).length ? [] : [next]
}

/** Removes a connection, along with any rule that can't work without it. */
export function removeEdge(pipeline: PipelineData, edgeId: string): PipelineData {
  const graph = ensureGraph(pipeline)
  const edges = graph.edges.filter((e) => e.id !== edgeId)
  const edgeIds = new Set(edges.map((e) => e.id))
  return withGraph({
    steps: [],
    ...graph,
    edges,
    nodes: graph.nodes.map((n) => ({ ...n, rules: n.rules.flatMap((r) => dropMissingEdges(r, edgeIds)) }))
  })
}

/** Why two ports can't be joined, in words for the person, or null when they can. */
export function connectionProblem(nodes: GraphNode[], edges: Edge[], edge: Omit<Edge, 'id'>): string | null {
  const source = nodes.find((n) => n.id === edge.sourceNodeId)
  const target = nodes.find((n) => n.id === edge.targetNodeId)
  const from = source?.outputPorts.find((p) => p.id === edge.sourcePortId)
  const to = target?.inputPorts.find((p) => p.id === edge.targetPortId)
  if (source == null || target == null || from == null || to == null) return "Can't connect: that step no longer exists."
  if (!arePortTypesCompatible(from.type, to.type)) {
    return `Can't connect: ${source.name} produces ${from.type}, but ${target.name} expects ${to.type}.`
  }
  const same = (e: Omit<Edge, 'id'>): boolean =>
    e.sourceNodeId === edge.sourceNodeId &&
    e.sourcePortId === edge.sourcePortId &&
    e.targetNodeId === edge.targetNodeId &&
    e.targetPortId === edge.targetPortId
  if (edges.some(same)) return `${source.name} and ${target.name} are already connected.`

  // Each step waits for everything before it, so a circle would never start.
  if (reachableFrom(target.id, edges, loopBackEdgeIds(nodes)).has(source.id)) return `Can't connect: ${target.name} runs before ${source.name}, so neither could start.`
  return null
}

/** What stops each step from running, in words for the person. Steps without problems are left out. */
export function pipelineProblems(pipeline: PipelineData, pipelineNames: string[]): Map<string, string[]> {
  const { nodes, edges, entryPoints } = ensureGraph(pipeline)
  const problems = new Map<string, string[]>()
  for (const node of nodes) {
    const { step } = node
    const found: string[] = []
    const blank = (key: string): boolean => {
      const value = (step as Record<string, unknown>)[key]
      return typeof value !== 'string' || value.trim() === ''
    }
    if (step.name.trim() === '') found.push('Give this step a name')
    else if (nodes.some((n) => n !== node && n.step.name === step.name)) found.push('Another step has the same name')
    if (step.type === 'invoke-model' && blank('model')) found.push('Choose a model')
    if (step.type === 'invoke-model') found.push(...((step as InvokeModelStep).tools ?? []).flatMap((name) => toolAccessProblem(name) ?? []))
    if (step.type === 'run-shell' && blank('command')) found.push('Enter a command')
    if (step.type === 'custom' && blank('exec')) found.push('Enter a program to run')
    found.push(...secretProblems(step))
    const call = toolCall(step)
    if (call != null) found.push(...toolCallProblems(call))
    if (step.type === 'if-grade-below' && blank('dimension')) found.push('Enter what is graded')
    if (step.type === 'per-item' && !pipelineNames.includes(String(step['subPipelineName']))) {
      found.push('Choose a pipeline to run')
    }
    if (step.type === 'handoff' && blank('targetPipelineName')) found.push('Choose the next pipeline')
    for (const port of node.inputPorts) {
      const fed =
        edges.some((e) => e.targetNodeId === node.id && e.targetPortId === port.id) ||
        entryPoints.some(
          (e) =>
            e.targetNodeId === node.id &&
            (e.targetPortId ?? node.inputPorts[0].id) === port.id &&
            (e.defaultInputItems?.length ?? 0) >= port.minItems
        )
      if (port.minItems > 0 && !fed) {
        found.push(port.type === 'any' ? 'Nothing is connected to its input' : `Nothing gives it ${port.type}`)
      }
    }
    if (found.length > 0) problems.set(node.id, found)
  }
  return problems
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
    ...(optStr(obj, 'text') != null ? { text: optStr(obj, 'text') } : {}),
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
    rules,
    ...(typeof obj['riskyAction'] === 'boolean' ? { riskyAction: obj['riskyAction'] } : {}),
    ...(optNum(obj, 'budgetLimitTokens') != null ? { budgetLimitTokens: optNum(obj, 'budgetLimitTokens') } : {})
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
    ...(defaultInputItems != null ? { defaultInputItems } : {}),
    ...(optStr(obj, 'task') != null ? { task: optStr(obj, 'task') } : {}),
    ...(optStr(obj, 'schedule') != null ? { schedule: optStr(obj, 'schedule') } : {}),
    ...(optStr(obj, 'timeZone') != null ? { timeZone: optStr(obj, 'timeZone') } : {}),
    ...(optStr(obj, 'event') != null ? { event: optStr(obj, 'event') as EntryPoint['event'] } : {}),
    ...(optStr(obj, 'files') != null ? { files: optStr(obj, 'files') } : {}),
    ...(optStr(obj, 'pipeline') != null ? { pipeline: optStr(obj, 'pipeline') } : {}),
    ...(optStr(obj, 'result') != null ? { result: optStr(obj, 'result') as EntryPoint['result'] } : {})
  }
}
