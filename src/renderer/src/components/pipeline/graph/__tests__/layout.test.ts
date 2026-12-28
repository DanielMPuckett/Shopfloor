import { describe, expect, it } from 'vitest'
import { insertStep, withGraph } from '@shared/pipeline-graph'
import type { PipelineData } from '@shared/pipeline-types'
import { defined } from '@shared/testing/defined'
import { layoutGraph } from '../layout'

const step = (name: string): PipelineData['steps'][number] => ({ type: 'run-shell', name, command: name })

describe('layoutGraph', () => {
  it('draws every step to the right of all the steps it waits for', () => {
    // a > c > d, and the longer way a > b > x > c, which has to push d along too.
    const base = withGraph({ steps: ['a', 'c', 'd'].map(step) })
    const beside = insertStep(base, step('b'), { where: 'after', nodeId: 'node-0' }).pipeline
    const longer = insertStep(beside, step('x'), { where: 'after', nodeId: 'node-3' }).pipeline
    const nodes = defined(longer.nodes)
    const edges = [
      { id: 'short', sourceNodeId: 'node-0', sourcePortId: 'out', targetNodeId: 'node-1', targetPortId: 'in' },
      ...defined(longer.edges)
    ]
    const positions = layoutGraph(nodes, edges)
    for (const e of edges) {
      expect(defined(positions.get(e.sourceNodeId)).x).toBeLessThan(defined(positions.get(e.targetNodeId)).x)
    }
  })

  it('still places steps that form a circle', () => {
    const { nodes = [], edges = [] } = withGraph({ steps: ['a', 'b'].map(step) })
    const back = { id: 'back', sourceNodeId: 'node-1', sourcePortId: 'out', targetNodeId: 'node-0', targetPortId: 'in' }
    expect(layoutGraph(nodes, [...edges, back]).size).toBe(2)
  })
})
