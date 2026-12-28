import { describe, it, expect } from 'vitest'
import { appendStep, isSimpleChain, moveStep, removeStep, replaceStep, withGraph } from '../pipeline-graph'
import type { PipelineData, PipelineStep, Rule } from '../pipeline-types'
import { defined } from '../testing/defined'

const step = (name: string): PipelineStep => ({ type: 'run-shell', name, command: name })
const chain = (...names: string[]): PipelineData => withGraph({ steps: names.map(step) })

/** The connections as "a>b", by step name. */
function links(p: PipelineData): string[] {
  const names = new Map(defined(p.nodes).map((n) => [n.id, n.name]))
  return defined(p.edges).map((e) => `${names.get(e.sourceNodeId)}>${names.get(e.targetNodeId)}`)
}
const names = (p: PipelineData): string[] => p.steps.map((s) => s.name)
const start = (p: PipelineData): string | undefined =>
  p.nodes?.find((n) => n.id === p.entryPoints?.[0]?.targetNodeId)?.name

function withRule(p: PipelineData, index: number, rule: Partial<Rule>): PipelineData {
  const full: Rule = { id: 'r', kind: 'loop', tier: 'locked', governanceScope: 'both', ...rule }
  return { ...p, nodes: defined(p.nodes).map((n, i) => (i === index ? { ...n, rules: [full] } : n)) }
}

describe('editing a pipeline as a list of steps', () => {
  it('adds steps to an empty pipeline and joins them', () => {
    const p = appendStep(appendStep({ steps: [], nodes: [], edges: [], entryPoints: [] }, step('a')), step('b'))
    expect(names(p)).toEqual(['a', 'b'])
    expect(links(p)).toEqual(['a>b'])
    expect(start(p)).toBe('a')
    expect(defined(p.nodes).map((n) => n.inputPorts[0].minItems)).toEqual([0, 1])
  })

  it('gives a step added after a removal its own id', () => {
    const p = appendStep(removeStep(chain('a', 'b', 'c'), 0), step('d'))
    expect(new Set(defined(p.nodes).map((n) => n.id)).size).toBe(3)
    expect(links(p)).toEqual(['b>c', 'c>d'])
  })

  it('changes a step without touching its rules or connections', () => {
    const before = withRule(chain('a', 'b'), 0, { kind: 'judgment-call' })
    const p = replaceStep(before, 0, step('renamed'))
    expect(names(p)).toEqual(['renamed', 'b'])
    expect(defined(p.nodes)[0].rules).toHaveLength(1)
    expect(links(p)).toEqual(['renamed>b'])
  })

  it('closes the gap when a step is removed, and moves the start', () => {
    expect(links(removeStep(chain('a', 'b', 'c'), 1))).toEqual(['a>c'])
    const p = removeStep(chain('a', 'b', 'c'), 0)
    expect(links(p)).toEqual(['b>c'])
    expect(start(p)).toBe('b')
    expect(defined(p.nodes)[0].inputPorts[0].minItems).toBe(0)
    expect(removeStep(chain('a'), 0)).toEqual({ steps: [], nodes: [], edges: [], entryPoints: [] })
  })

  it('keeps a branch rule pointing at a real edge when the step after it is removed', () => {
    const p = removeStep(withRule(chain('a', 'b', 'c'), 0, { kind: 'branch', thenEdgeId: 'edge-0' }), 1)
    const rule = defined(p.nodes)[0].rules[0]
    expect(defined(p.edges).map((e) => e.id)).toContain(rule.thenEdgeId)
  })

  it('does not turn a removed check’s loop into a normal connection', () => {
    const base = chain('build', 'check')
    const [build, check] = defined(base.nodes)
    const back = { id: 'back', sourceNodeId: check.id, sourcePortId: 'out', targetNodeId: build.id, targetPortId: 'in' }
    const looped = withRule({ ...base, edges: [...defined(base.edges), back] }, 1, { loopBackEdgeId: 'back', maxIterations: 3 })
    expect(links(removeStep(looped, 1))).toEqual([])
    // Removing the loop's target removes the loop rule with it.
    const p = removeStep(looped, 0)
    expect(links(p)).toEqual([])
    expect(defined(p.nodes)[0].rules).toEqual([])
  })

  it('reorders a chain', () => {
    const p = defined(moveStep(chain('a', 'b', 'c'), 2, 0))
    expect(names(p)).toEqual(['c', 'a', 'b'])
    expect(links(p)).toEqual(['c>a', 'a>b'])
    expect(start(p)).toBe('c')
    expect(defined(p.nodes).map((n) => n.inputPorts[0].minItems)).toEqual([0, 1, 1])
    expect(new Set(defined(p.edges).map((e) => e.id)).size).toBe(2)
  })

  it('refuses to reorder when the list order is not the run order, or types would clash', () => {
    const base = chain('a', 'b', 'c')
    const nodes = defined(base.nodes)
    const fork = { id: 'x', sourceNodeId: nodes[0].id, sourcePortId: 'out', targetNodeId: nodes[2].id, targetPortId: 'in' }
    const forked = { ...base, edges: [...defined(base.edges), fork] }
    expect(isSimpleChain(forked)).toBe(false)
    expect(moveStep(forked, 0, 1)).toBeNull()

    const typed = {
      ...base,
      nodes: nodes.map((n, i) =>
        i === 0
          ? { ...n, outputPorts: [{ ...n.outputPorts[0], type: 'text' }] }
          : i === 2
            ? { ...n, inputPorts: [{ ...n.inputPorts[0], type: 'image' }] }
            : n
      )
    }
    expect(moveStep(typed, 1, 2)).toBeNull()
  })
})
