// What a person can choose when they write a rule, and how that becomes a rule
// and a connection in the graph. Pure: used by the rule editor.
import type { Edge, GraphNode, PipelineData, Rule, RuleDraft, RuleTier } from './pipeline-types'
import { connectionProblem, loopBackEdgeIds, reachableFrom, removeEdge, unusedId, withGraph } from './pipeline-graph'

export interface RuleSettings {
  /** The rule in the person's own words. Agents are told it, and reviewers see it. */
  text: string
  /** 'passes': the step ends without an error. 'person': someone accepts the result. */
  check: 'passes' | 'grade' | 'person'
  /** For 'grade'. */
  dimension: string
  threshold: string
  /** What happens when the check fails. Someone who doesn't accept a result stops the run. */
  otherwise: 'stop' | 'go-to' | 'go-back'
  targetNodeId: string
  /** For 'go-back'. */
  times: number
  tier: RuleTier
}

export const NEW_RULE: RuleSettings = {
  text: '',
  check: 'passes',
  dimension: 'quality',
  threshold: 'B',
  otherwise: 'stop',
  targetNodeId: '',
  times: 3,
  tier: 'overridable'
}

/** What a sentence seems to ask for. Nothing is saved until the person agrees. */
export function settingsFromDraft(draft: RuleDraft, current: RuleSettings): RuleSettings {
  const condition = draft.check?.condition
  const text = draft.instructionText
  if (condition == null) return { ...current, text, check: 'person' }
  if (condition.source !== 'grade') return { ...current, text, check: 'passes' }
  return {
    ...current,
    text,
    check: 'grade',
    dimension: condition.dimension ?? current.dimension,
    // Work is graded in whole letters, so "B+" asks for a B here. The person sees that before saving.
    threshold: condition.threshold?.charAt(0) ?? current.threshold
  }
}

/** The exit code that a rule asks for. Any check that isn't about one comes down to 0. */
const expectedCode = (rule: Rule): number =>
  rule.condition?.source === 'exit-code' ? (rule.condition.expectedExitCode ?? 0) : 0

/** The rule as the editor shows it, or null for a kind that is only edited in the code view. */
export function settingsOf(rule: Rule, edges: Edge[]): RuleSettings | null {
  const base = { ...NEW_RULE, text: rule.text ?? '', tier: rule.tier }
  if (rule.kind === 'judgment-call') return { ...base, check: 'person' }
  if (rule.kind === 'branch' || expectedCode(rule) !== 0) return null
  const edgeId = rule.kind === 'loop' ? rule.loopBackEdgeId : rule.fallbackEdgeId
  return {
    ...base,
    ...(rule.condition?.source === 'grade'
      ? { check: 'grade', dimension: rule.condition.dimension ?? '', threshold: rule.condition.threshold ?? '' }
      : { check: 'passes' }),
    otherwise: rule.kind === 'loop' ? 'go-back' : edgeId != null ? 'go-to' : 'stop',
    targetNodeId: edges.find((e) => e.id === edgeId)?.targetNodeId ?? '',
    times: rule.maxIterations ?? NEW_RULE.times
  }
}

/** The steps a failed check can lead to: earlier ones to go back to, or others to go to instead. */
export function ruleTargets(nodes: GraphNode[], edges: Edge[], nodeId: string, otherwise: RuleSettings['otherwise']): GraphNode[] {
  if (otherwise === 'stop') return []
  const back = loopBackEdgeIds(nodes)
  return nodes.filter((n) => {
    const runsBefore = reachableFrom(n.id, edges, back).has(nodeId)
    return otherwise === 'go-back' ? runsBefore : !runsBefore && n.inputPorts.length > 0
  })
}

/** What is still missing, in words for the person, or null when the rule can be saved. */
export function ruleProblem(settings: RuleSettings): string | null {
  if (settings.check === 'person') return null
  if (settings.check === 'grade' && settings.dimension.trim() === '') return 'Enter what is graded'
  if (settings.otherwise !== 'stop' && settings.targetNodeId === '') return 'Choose a step'
  if (settings.otherwise === 'go-back' && !(settings.times >= 1)) return 'Enter how many times'
  return null
}

/** Removes a rule, and the connection only that rule used. */
export function removeRule(pipeline: PipelineData, nodeId: string, ruleId: string): PipelineData {
  const graph = withGraph(pipeline)
  const rule = graph.nodes?.find((n) => n.id === nodeId)?.rules.find((r) => r.id === ruleId)
  const edgeIds = [rule?.loopBackEdgeId, rule?.fallbackEdgeId].filter((id) => id != null)
  const without = withGraph({
    ...graph,
    nodes: graph.nodes?.map((n) => (n.id === nodeId ? { ...n, rules: n.rules.filter((r) => r.id !== ruleId) } : n))
  })
  return edgeIds.reduce((p, edgeId) => removeEdge(p, edgeId), without)
}

/** Adds a rule to a step, or changes the one with `ruleId`. Throws, in words for the person, when it can't work. */
export function saveRule(pipeline: PipelineData, nodeId: string, settings: RuleSettings, ruleId?: string): PipelineData {
  const problem = ruleProblem(settings)
  if (problem != null) throw new Error(problem)

  const position = withGraph(pipeline).nodes?.find((n) => n.id === nodeId)?.rules.findIndex((r) => r.id === ruleId) ?? -1
  const base = ruleId != null ? removeRule(pipeline, nodeId, ruleId) : withGraph(pipeline)
  const { nodes = [], edges = [] } = base
  const node = nodes.find((n) => n.id === nodeId)
  if (node == null) throw new Error('That step no longer exists')

  const rule: Rule = {
    id: ruleId ?? unusedId('rule', nodes.flatMap((n) => n.rules)),
    kind: settings.check === 'person' ? 'judgment-call' : settings.otherwise === 'go-back' ? 'loop' : 'fallback',
    tier: settings.tier,
    governanceScope: 'both',
    ...(settings.text.trim() !== '' ? { text: settings.text.trim() } : {})
  }
  const nextEdges = [...edges]
  let outputPorts = node.outputPorts
  if (settings.check !== 'person') {
    rule.condition =
      settings.check === 'grade'
        ? { source: 'grade', dimension: settings.dimension.trim(), threshold: settings.threshold }
        : { source: 'check' }
    if (settings.otherwise !== 'stop') {
      const target = nodes.find((n) => n.id === settings.targetNodeId)
      if (target == null) throw new Error('Choose a step')
      const edge = {
        id: unusedId('edge', edges),
        sourceNodeId: nodeId,
        sourcePortId: outputPorts[0]?.id ?? 'out',
        targetNodeId: target.id,
        targetPortId: target.inputPorts[0]?.id ?? ''
      }
      // A step that has produced nothing so far still has to say why it failed.
      if (outputPorts.length === 0) {
        outputPorts = [{ id: 'out', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }]
      }
      const blocked = connectionProblem(
        nodes.map((n) => (n === node ? { ...n, outputPorts } : n)),
        // Going back makes a circle on purpose, so only the types matter there.
        settings.otherwise === 'go-back' ? [] : edges,
        edge
      )
      if (blocked != null && !(settings.otherwise === 'go-back' && target.id === nodeId)) throw new Error(blocked)
      nextEdges.push(edge)
      if (settings.otherwise === 'go-back') {
        rule.loopBackEdgeId = edge.id
        rule.maxIterations = Math.floor(settings.times)
      } else {
        rule.fallbackEdgeId = edge.id
      }
    }
  }

  const rules = [...node.rules]
  rules.splice(position === -1 ? rules.length : position, 0, rule)
  return withGraph({
    ...base,
    nodes: nodes.map((n) => (n === node ? { ...n, outputPorts, rules } : n)),
    edges: nextEdges
  })
}

/** What a rule does, in one sentence. */
export function describeRule(rule: Rule, nodes: GraphNode[], edges: Edge[]): string {
  const nameAt = (edgeId?: string): string => {
    const target = edges.find((e) => e.id === edgeId)?.targetNodeId
    return nodes.find((n) => n.id === target)?.name ?? 'a missing step'
  }
  if (rule.kind === 'judgment-call') return 'A person accepts the result, or the run stops.'
  const { condition } = rule
  const code = expectedCode(rule)
  const fails =
    condition?.source === 'grade'
      ? `If ${condition.dimension} is graded below ${condition.threshold}`
      : code !== 0
        ? `If it doesn't exit with code ${code}`
        : 'If it fails'
  if (rule.kind === 'branch') {
    const paths = [
      rule.thenEdgeId != null ? `${fails}, go to ${nameAt(rule.thenEdgeId)}` : null,
      rule.elseEdgeId != null ? `${rule.thenEdgeId != null ? 'otherwise' : 'Unless it does'}, go to ${nameAt(rule.elseEdgeId)}` : null
    ]
    return `${paths.filter((p) => p != null).join('; ')}.`
  }
  if (rule.kind === 'loop') return `${fails}, go back to ${nameAt(rule.loopBackEdgeId)}, ${rule.maxIterations ?? 1} times at most.`
  if (rule.tier === 'recommended') return `${fails}, only warn.`
  const action = rule.fallbackEdgeId != null ? `go to ${nameAt(rule.fallbackEdgeId)}` : 'stop the run'
  return `${fails}, ${rule.tier === 'overridable' ? 'ask me, or ' : ''}${action}.`
}
