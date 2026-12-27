import { describe, it, expect } from 'vitest'
import type { Edge, GraphNode, Port } from '@shared/pipeline-types'
import {
  MANY_INTO_ONE_THRESHOLD,
  computeManyIntoOnePortCounts,
  manyIntoOnePortKey,
  reconcileDismissed,
  shouldShowManyIntoOneCallout
} from '../ManyIntoOneAssistant'

function port(id: string, overrides: Partial<Port> = {}): Port {
  return { id, type: 'agent-output', minItems: 1, maxItems: 1, allowsMixedTypes: false, ...overrides }
}

function node(id: string, overrides: Partial<GraphNode> = {}): GraphNode {
  return {
    id,
    name: id,
    step: { type: 'invoke-model', name: id, model: 'anthropic/claude-sonnet-5-5' },
    inputPorts: [port(`${id}-in`)],
    outputPorts: [port(`${id}-out`)],
    rules: [],
    ...overrides
  }
}

function edgeInto(sourceId: string, targetId: string, targetPortId: string): Edge {
  return {
    id: `edge-${sourceId}-${targetId}`,
    sourceNodeId: sourceId,
    sourcePortId: `${sourceId}-out`,
    targetNodeId: targetId,
    targetPortId
  }
}

describe('computeManyIntoOnePortCounts', () => {
  it('counts distinct incoming edges on a single-item input port', () => {
    const target = node('target')
    const sources = ['a', 'b', 'c'].map((id) => node(id))
    const edges = sources.map((s) => edgeInto(s.id, 'target', 'target-in'))
    const nodes = [...sources, target]

    const counts = computeManyIntoOnePortCounts(nodes, edges)
    const key = manyIntoOnePortKey('target', 'target-in')
    expect(counts.get(key)?.count).toBe(3)
    expect(counts.get(key)?.nodeName).toBe('target')
  })

  it('does not flag a port with only one incoming edge', () => {
    const target = node('target')
    const source = node('a')
    const nodes = [source, target]
    const edges = [edgeInto('a', 'target', 'target-in')]

    const counts = computeManyIntoOnePortCounts(nodes, edges)
    expect(counts.size).toBe(0)
  })

  it('ignores ports that already accept many items (maxItems !== 1)', () => {
    const target = node('target', { inputPorts: [port('target-in', { maxItems: null })] })
    const sources = ['a', 'b', 'c'].map((id) => node(id))
    const edges = sources.map((s) => edgeInto(s.id, 'target', 'target-in'))
    const nodes = [...sources, target]

    const counts = computeManyIntoOnePortCounts(nodes, edges)
    expect(counts.size).toBe(0)
  })

  it('excludes nodes already converted to per-item — nothing left to flag post-conversion', () => {
    const target = node('target', {
      step: { type: 'per-item', name: 'target', subPipelineName: 'sub', waitForAll: true }
    })
    const sources = ['a', 'b', 'c'].map((id) => node(id))
    const edges = sources.map((s) => edgeInto(s.id, 'target', 'target-in'))
    const nodes = [...sources, target]

    const counts = computeManyIntoOnePortCounts(nodes, edges)
    expect(counts.size).toBe(0)
  })
})

describe('dismiss / re-trigger sequence (sticky dismiss, reset only on drop-then-reclimb)', () => {
  it('does not re-show after dismissing at 3 and then wiring a 4th item, but does reset once the count drops to 1 and climbs back above threshold', () => {
    const key = manyIntoOnePortKey('target', 'target-in')

    // 1. Wired to 3 — above threshold, callout should show.
    let count = 3
    let edges = Array.from({ length: count }, (_, i) => edgeInto(`s${i}`, 'target', 'target-in'))
    let nodes = [...Array.from({ length: count }, (_, i) => node(`s${i}`)), node('target')]
    let counts = computeManyIntoOnePortCounts(nodes, edges)
    let dismissed: ReadonlySet<string> = new Set()
    expect(shouldShowManyIntoOneCallout(counts, dismissed, key)).toBe(true)

    // 2. Dismiss at count=3.
    dismissed = new Set(dismissed).add(key)
    expect(shouldShowManyIntoOneCallout(counts, dismissed, key)).toBe(false)

    // 3. Wire a 4th item immediately after dismissing — must NOT re-prompt.
    count = 4
    edges = Array.from({ length: count }, (_, i) => edgeInto(`s${i}`, 'target', 'target-in'))
    nodes = [...Array.from({ length: count }, (_, i) => node(`s${i}`)), node('target')]
    counts = computeManyIntoOnePortCounts(nodes, edges)
    dismissed = reconcileDismissed(dismissed, counts)
    expect(dismissed.has(key)).toBe(true)
    expect(shouldShowManyIntoOneCallout(counts, dismissed, key)).toBe(false)

    // 4. Remove edges back down to 1 — the condition genuinely clears.
    count = 1
    edges = Array.from({ length: count }, (_, i) => edgeInto(`s${i}`, 'target', 'target-in'))
    nodes = [...Array.from({ length: count }, (_, i) => node(`s${i}`)), node('target')]
    counts = computeManyIntoOnePortCounts(nodes, edges)
    dismissed = reconcileDismissed(dismissed, counts)
    expect(dismissed.has(key)).toBe(false)

    // 5. Re-add edges back above the threshold — treated as a new instance,
    //    so the recommendation re-prompts.
    count = MANY_INTO_ONE_THRESHOLD
    edges = Array.from({ length: count }, (_, i) => edgeInto(`s${i}`, 'target', 'target-in'))
    nodes = [...Array.from({ length: count }, (_, i) => node(`s${i}`)), node('target')]
    counts = computeManyIntoOnePortCounts(nodes, edges)
    dismissed = reconcileDismissed(dismissed, counts)
    expect(shouldShowManyIntoOneCallout(counts, dismissed, key)).toBe(true)
  })

  it('does not reset just because the count keeps climbing without ever dropping to <=1', () => {
    const key = manyIntoOnePortKey('target', 'target-in')
    let dismissed: ReadonlySet<string> = new Set([key])

    for (const count of [4, 5, 6, 10]) {
      const edges = Array.from({ length: count }, (_, i) => edgeInto(`s${i}`, 'target', 'target-in'))
      const nodes = [...Array.from({ length: count }, (_, i) => node(`s${i}`)), node('target')]
      const counts = computeManyIntoOnePortCounts(nodes, edges)
      dismissed = reconcileDismissed(dismissed, counts)
      expect(dismissed.has(key)).toBe(true)
      expect(shouldShowManyIntoOneCallout(counts, dismissed, key)).toBe(false)
    }
  })
})
