import { describe, it, expect } from 'vitest'
import {
  migratePipelineToGraph,
  isGraphShaped,
  ensureGraph,
  arePortTypesCompatible,
  validateGraphEdges,
  IncompatiblePortTypesError,
  validateRule,
  validateGraphRules,
  evaluateCondition,
  isRecordedFailure
} from '../pipeline-graph'
import type { Pipeline, GraphNode, Edge, Rule } from '../pipeline-types'

describe('migratePipelineToGraph', () => {
  it('produces one node per step with the step untouched', () => {
    const pipeline: Pipeline = {
      steps: [
        { type: 'invoke-model', name: 'implement', model: 'anthropic/claude-sonnet-5-5' },
        { type: 'run-tests', name: 'verify', command: 'pnpm test' }
      ]
    }

    const { nodes } = migratePipelineToGraph(pipeline)

    expect(nodes).toHaveLength(2)
    expect(nodes[0].name).toBe('implement')
    expect(nodes[0].step).toEqual(pipeline.steps[0])
    expect(nodes[1].name).toBe('verify')
    expect(nodes[1].step).toEqual(pipeline.steps[1])
  })

  it('produces one edge per sequential ordering, matching original step order', () => {
    const pipeline: Pipeline = {
      steps: [
        { type: 'invoke-model', name: 'a', model: 'ollama/llama3' },
        { type: 'run-shell', name: 'b', command: 'echo b' },
        { type: 'run-shell', name: 'c', command: 'echo c' }
      ]
    }

    const { nodes, edges } = migratePipelineToGraph(pipeline)

    expect(edges).toHaveLength(2)
    expect(edges[0]).toMatchObject({ sourceNodeId: nodes[0].id, targetNodeId: nodes[1].id })
    expect(edges[1]).toMatchObject({ sourceNodeId: nodes[1].id, targetNodeId: nodes[2].id })
  })

  it('produces exactly one default manual entry point targeting the first node', () => {
    const pipeline: Pipeline = { steps: [{ type: 'run-shell', name: 'only', command: 'echo hi' }] }
    const { nodes, entryPoints } = migratePipelineToGraph(pipeline)

    expect(entryPoints).toHaveLength(1)
    expect(entryPoints[0]).toMatchObject({ kind: 'manual', targetNodeId: nodes[0].id })
  })

  it('loses no field on any of the six existing step types', () => {
    const pipeline: Pipeline = {
      steps: [
        {
          type: 'invoke-model',
          name: 'm',
          model: 'anthropic/x',
          system_prompt: 'sp',
          continue_on_error: true,
          cache_output: true,
          mcp_servers: ['playwright']
        },
        { type: 'run-shell', name: 's', command: 'echo', continue_on_error: true },
        { type: 'run-tests', name: 't', command: 'pnpm test', continue_on_error: true },
        { type: 'human-gate', name: 'h', prompt: 'p', approve_label: 'ok', reject_label: 'no' },
        { type: 'if-grade-below', name: 'i', dimension: 'd', threshold: 'C', then_pipeline: 'fix', else_pipeline: 'ok' },
        { type: 'custom', name: 'cu', exec: './run.sh', inputs: ['x'], outputs: ['y'], timeout: 10 }
      ]
    }

    const { nodes } = migratePipelineToGraph(pipeline)
    nodes.forEach((node, i) => expect(node.step).toEqual(pipeline.steps[i]))
  })

  it('gives the first node a zero-minItems input port (nothing upstream feeds it)', () => {
    const pipeline: Pipeline = { steps: [{ type: 'run-shell', name: 'first', command: 'echo' }] }
    const { nodes } = migratePipelineToGraph(pipeline)
    expect(nodes[0].inputPorts[0].minItems).toBe(0)
  })

  it('handles an empty pipeline with no nodes/edges/entry points', () => {
    const { nodes, edges, entryPoints } = migratePipelineToGraph({ steps: [] })
    expect(nodes).toHaveLength(0)
    expect(edges).toHaveLength(0)
    expect(entryPoints).toHaveLength(0)
  })
})

describe('isGraphShaped / ensureGraph', () => {
  it('is false for a plain flat pipeline and true once nodes exist', () => {
    const flat: Pipeline = { steps: [{ type: 'run-shell', name: 'a', command: 'echo' }] }
    expect(isGraphShaped(flat)).toBe(false)

    const migrated = { ...flat, ...migratePipelineToGraph(flat) }
    expect(isGraphShaped(migrated)).toBe(true)
  })

  it('ensureGraph migrates on demand and is idempotent for an already-graph pipeline', () => {
    const flat: Pipeline = { steps: [{ type: 'run-shell', name: 'a', command: 'echo' }] }
    const graph = ensureGraph(flat)
    expect(graph.nodes).toHaveLength(1)

    const alreadyGraph: Pipeline = { steps: flat.steps, ...graph }
    expect(ensureGraph(alreadyGraph)).toEqual(graph)
  })
})

describe('arePortTypesCompatible / validateGraphEdges', () => {
  it('treats equal types and "any" as compatible', () => {
    expect(arePortTypesCompatible('text', 'text')).toBe(true)
    expect(arePortTypesCompatible('text', 'any')).toBe(true)
    expect(arePortTypesCompatible('any', 'image')).toBe(true)
  })

  it('refuses mismatched concrete types', () => {
    expect(arePortTypesCompatible('text', 'image')).toBe(false)
  })

  function makeNode(id: string, outType = 'any', inType = 'any'): GraphNode {
    return {
      id,
      name: id,
      step: { type: 'custom', name: id, exec: 'true' },
      inputPorts: [{ id: 'in', type: inType, minItems: 0, maxItems: null, allowsMixedTypes: true }],
      outputPorts: [{ id: 'out', type: outType, minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: []
    }
  }

  it('accepts a graph whose edges connect compatible ports', () => {
    const nodes = [makeNode('a', 'text', 'any'), makeNode('b', 'any', 'text')]
    const edges: Edge[] = [{ id: 'e1', sourceNodeId: 'a', sourcePortId: 'out', targetNodeId: 'b', targetPortId: 'in' }]
    expect(() => validateGraphEdges(nodes, edges)).not.toThrow()
  })

  it('refuses an edge connecting incompatible port types (data-layer validation)', () => {
    const nodes = [makeNode('a', 'text', 'any'), makeNode('b', 'image', 'image')]
    const edges: Edge[] = [{ id: 'e1', sourceNodeId: 'a', sourcePortId: 'out', targetNodeId: 'b', targetPortId: 'in' }]
    expect(() => validateGraphEdges(nodes, edges)).toThrow(IncompatiblePortTypesError)
  })
})

describe('validateRule / validateGraphRules', () => {
  it('rejects a loop rule with no iteration limit', () => {
    const rule: Rule = { id: 'r1', kind: 'loop', tier: 'overridable', governanceScope: 'both', loopBackEdgeId: 'e1' }
    expect(validateRule(rule)).toEqual(
      expect.arrayContaining([expect.stringContaining('maxIterations')])
    )
  })

  it('accepts a loop rule with a positive iteration limit', () => {
    const rule: Rule = {
      id: 'r1',
      kind: 'loop',
      tier: 'overridable',
      governanceScope: 'both',
      loopBackEdgeId: 'e1',
      maxIterations: 3
    }
    expect(validateRule(rule)).toEqual([])
  })

  it('aggregates errors across a graph', () => {
    const badRule: Rule = { id: 'r1', kind: 'loop', tier: 'locked', governanceScope: 'both' }
    const node: GraphNode = {
      id: 'n',
      name: 'n',
      step: { type: 'custom', name: 'n', exec: 'true' },
      inputPorts: [],
      outputPorts: [],
      rules: [badRule]
    }
    expect(validateGraphRules([node])).toHaveLength(1)
  })
})

describe('evaluateCondition / isRecordedFailure', () => {
  it('evaluates a grade condition against a recorded grade, never an agent claim', () => {
    const condition = { source: 'grade' as const, dimension: 'spec_adherence', threshold: 'C' }
    expect(evaluateCondition(condition, { kind: 'grade', grades: [{ dimension: 'spec_adherence', grade: 'D' }] })).toBe(
      true
    )
    expect(evaluateCondition(condition, { kind: 'grade', grades: [{ dimension: 'spec_adherence', grade: 'A' }] })).toBe(
      false
    )
  })

  it('a fallback-relevant failure is only recorded run error or failed check', () => {
    expect(isRecordedFailure({ kind: 'failure' })).toBe(true)
    expect(isRecordedFailure({ kind: 'check', passed: false })).toBe(true)
    expect(isRecordedFailure({ kind: 'check', passed: true })).toBe(false)
    expect(isRecordedFailure({ kind: 'check', passed: true, exitCode: 0 })).toBe(false)
  })
})
