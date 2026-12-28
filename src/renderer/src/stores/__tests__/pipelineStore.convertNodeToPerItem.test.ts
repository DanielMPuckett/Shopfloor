import { defined } from '../../../../shared/testing/defined'
import { describe, it, expect, beforeEach } from 'vitest'
import type { Edge, GraphNode, PipelineAST, Port } from '@shared/pipeline-types'
import { usePipelineStore } from '../pipelineStore'

function port(id: string, overrides: Partial<Port> = {}): Port {
  return { id, type: 'agent-output', minItems: 1, maxItems: 1, allowsMixedTypes: false, ...overrides }
}

function buildAst(): PipelineAST {
  const target: GraphNode = {
    id: 'target',
    name: 'Review all',
    step: { type: 'invoke-model', name: 'review-all', model: 'anthropic/claude-sonnet-5-5', system_prompt: 'Review everything' },
    inputPorts: [port('target-in')],
    outputPorts: [port('target-out')],
    rules: []
  }
  const sources: GraphNode[] = ['a', 'b', 'c'].map((id) => ({
    id,
    name: id,
    step: { type: 'invoke-model', name: id, model: 'anthropic/claude-sonnet-5-5' },
    inputPorts: [port(`${id}-in`)],
    outputPorts: [port(`${id}-out`)],
    rules: []
  }))
  const edges: Edge[] = sources.map((s) => ({
    id: `edge-${s.id}`,
    sourceNodeId: s.id,
    sourcePortId: `${s.id}-out`,
    targetNodeId: 'target',
    targetPortId: 'target-in'
  }))

  return {
    projectName: 'test-project',
    activePipeline: 'default',
    pipelines: {
      default: { steps: [], nodes: [...sources, target], edges }
    }
  }
}

describe('convertNodeToPerItem (M2-07 accept action)', () => {
  beforeEach(() => {
    usePipelineStore.setState({ ast: buildAst(), projectPath: null, activePipeline: 'default', conflict: null })
  })

  it('converts the node to the per-item kind without touching any edges', () => {
    const before = defined(usePipelineStore.getState().ast)
    const originalEdges = before.pipelines.default.edges

    usePipelineStore.getState().convertNodeToPerItem('default', 'target')

    const after = defined(usePipelineStore.getState().ast)
    const convertedNode = defined(defined(after.pipelines.default.nodes).find((n) => n.id === 'target'))
    expect(convertedNode.step.type).toBe('per-item')

    // Edges are byte-for-byte untouched — accepting isn't destructive, and
    // the edges are exactly what made the recommendation fire.
    expect(after.pipelines.default.edges).toBe(originalEdges)
    expect(after.pipelines.default.edges).toEqual(originalEdges)
    expect(after.pipelines.default.edges).toHaveLength(3)
  })

  it('preserves the original step by moving it into a new sub-pipeline, and defaults waitForAll to true', () => {
    usePipelineStore.getState().convertNodeToPerItem('default', 'target')

    const after = defined(usePipelineStore.getState().ast)
    const convertedNode = defined(defined(after.pipelines.default.nodes).find((n) => n.id === 'target'))
    const step = convertedNode.step as { type: string; subPipelineName: string; waitForAll: boolean; name: string }
    expect(step.waitForAll).toBe(true)
    expect(step.name).toBe('review-all')

    const subPipeline = after.pipelines[step.subPipelineName]
    expect(subPipeline).toBeDefined()
    expect(subPipeline.steps).toHaveLength(1)
    expect(subPipeline.steps[0]).toMatchObject({
      type: 'invoke-model',
      name: 'review-all',
      system_prompt: 'Review everything'
    })
  })

  it('leaves the other nodes and the rest of the graph untouched', () => {
    usePipelineStore.getState().convertNodeToPerItem('default', 'target')

    const after = defined(usePipelineStore.getState().ast)
    const others = defined(after.pipelines.default.nodes).filter((n) => n.id !== 'target')
    expect(others).toHaveLength(3)
    for (const n of others) {
      expect(n.step.type).toBe('invoke-model')
    }
  })

  it('is a no-op if the node does not exist', () => {
    const before = usePipelineStore.getState().ast
    usePipelineStore.getState().convertNodeToPerItem('default', 'does-not-exist')
    expect(usePipelineStore.getState().ast).toBe(before)
  })

  it('is a no-op if the node is already a per-item node', () => {
    const ast = buildAst()
    const target = defined(defined(ast.pipelines.default.nodes).find((n) => n.id === 'target'))
    target.step = { type: 'per-item', name: 'review-all', subPipelineName: 'already-sub', waitForAll: false }
    usePipelineStore.setState({ ast, projectPath: null, activePipeline: 'default', conflict: null })

    const before = usePipelineStore.getState().ast
    usePipelineStore.getState().convertNodeToPerItem('default', 'target')
    expect(usePipelineStore.getState().ast).toBe(before)
  })
})
