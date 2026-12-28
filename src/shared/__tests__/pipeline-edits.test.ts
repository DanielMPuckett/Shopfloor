import { describe, it, expect } from 'vitest'
import {
  connectionProblem,
  insertStep,
  loopBackEdgeIds,
  pipelineProblems,
  removeEdge,
  removeStep,
  replaceStep,
  withGraph
} from '../pipeline-graph'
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

const add = (p: PipelineData, name: string, ...where: ['after' | 'beside', string] | []): PipelineData =>
  insertStep(p, step(name), where[0] && { where: where[0], nodeId: defined(where[1]) }).pipeline

describe('editing a pipeline', () => {
  it('adds steps to an empty pipeline and joins them', () => {
    const p = add(add({ steps: [], nodes: [], edges: [], entryPoints: [] }, 'a'), 'b')
    expect(names(p)).toEqual(['a', 'b'])
    expect(links(p)).toEqual(['a>b'])
    expect(start(p)).toBe('a')
    expect(defined(p.nodes).map((n) => n.inputPorts[0].minItems)).toEqual([0, 1])
  })

  it('gives a step added after a removal its own id', () => {
    const p = add(removeStep(chain('a', 'b', 'c'), 'node-0'), 'd')
    expect(new Set(defined(p.nodes).map((n) => n.id)).size).toBe(3)
    expect(links(p)).toEqual(['b>c', 'c>d'])
  })

  it('changes a step without touching its rules or connections', () => {
    const before = withRule(chain('a', 'b'), 0, { kind: 'judgment-call' })
    const p = replaceStep(before, 'node-0', step('renamed'))
    expect(names(p)).toEqual(['renamed', 'b'])
    expect(defined(p.nodes)[0].rules).toHaveLength(1)
    expect(links(p)).toEqual(['renamed>b'])
  })

  it('closes the gap when a step is removed, and moves the start', () => {
    expect(links(removeStep(chain('a', 'b', 'c'), 'node-1'))).toEqual(['a>c'])
    const p = removeStep(chain('a', 'b', 'c'), 'node-0')
    expect(links(p)).toEqual(['b>c'])
    expect(start(p)).toBe('b')
    expect(defined(p.nodes)[0].inputPorts[0].minItems).toBe(0)
    expect(removeStep(chain('a'), 'node-0')).toEqual({ steps: [], nodes: [], edges: [], entryPoints: [] })
  })

  it('keeps a branch rule pointing at a real edge when the step after it is removed', () => {
    const p = removeStep(withRule(chain('a', 'b', 'c'), 0, { kind: 'branch', thenEdgeId: 'edge-0' }), 'node-1')
    const rule = defined(p.nodes)[0].rules[0]
    expect(defined(p.edges).map((e) => e.id)).toContain(rule.thenEdgeId)
  })

  it('does not turn a removed check’s loop into a normal connection', () => {
    const base = chain('build', 'check')
    const [build, check] = defined(base.nodes)
    const back = { id: 'back', sourceNodeId: check.id, sourcePortId: 'out', targetNodeId: build.id, targetPortId: 'in' }
    const looped = withRule({ ...base, edges: [...defined(base.edges), back] }, 1, { loopBackEdgeId: 'back', maxIterations: 3 })
    expect(links(removeStep(looped, 'node-1'))).toEqual([])
    // Removing the loop's target removes the loop rule with it.
    const p = removeStep(looped, 'node-0')
    expect(links(p)).toEqual([])
    expect(defined(p.nodes)[0].rules).toEqual([])
  })

  it('puts a step between two others', () => {
    const p = add(chain('a', 'b'), 'new', 'after', 'node-0')
    expect(names(p)).toEqual(['a', 'new', 'b'])
    expect(links(p).sort()).toEqual(['a>new', 'new>b'])
  })

  it('puts a step beside another, so that both run at once', () => {
    const p = add(chain('a', 'b', 'c'), 'new', 'beside', 'node-1')
    expect(links(p).sort()).toEqual(['a>b', 'a>new', 'b>c', 'new>c'])
    expect(pipelineProblems(p, [])).toEqual(new Map())
    expect(links(removeStep(p, 'node-3'))).toEqual(['a>b', 'b>c'])
    // Beside the first step nothing comes before it, so it must not wait.
    const first = add(chain('a', 'b'), 'new', 'beside', 'node-0')
    expect(links(first).sort()).toEqual(['a>b', 'new>b'])
    expect(defined(first.nodes).find((n) => n.name === 'new')?.inputPorts[0].minItems).toBe(0)
  })

  it('leaves connections alone that a rule decides about', () => {
    const p = add(withRule(chain('a', 'b'), 0, { kind: 'branch', thenEdgeId: 'edge-0' }), 'new', 'after', 'node-0')
    expect(links(p).sort()).toEqual(['a>b', 'a>new'])
  })

  it('gives a second step of the same name its own', () => {
    expect(names(add(add(chain('test'), 'test'), 'test'))).toEqual(['test', 'test-2', 'test-3'])
  })

  it('removes a connection, and the rule that needs it', () => {
    const p = removeEdge(withRule(chain('a', 'b', 'c'), 0, { kind: 'branch', thenEdgeId: 'edge-0' }), 'edge-0')
    expect(links(p)).toEqual(['b>c'])
    expect(defined(p.nodes)[0].rules).toEqual([])
  })
})

describe('checking a pipeline', () => {
  const join = (from: string, to: string): Parameters<typeof connectionProblem>[2] => ({
    sourceNodeId: from,
    sourcePortId: 'out',
    targetNodeId: to,
    targetPortId: 'in'
  })

  it('refuses connections that could not work, and says why', () => {
    const { nodes = [], edges = [] } = chain('a', 'b', 'c')
    expect(connectionProblem(nodes, edges, join('node-0', 'node-2'))).toBeNull()
    expect(connectionProblem(nodes, edges, join('node-0', 'node-1'))).toContain('already connected')
    expect(connectionProblem(nodes, edges, join('node-2', 'node-0'))).toContain('neither could start')
    expect(connectionProblem(nodes, edges, join('node-0', 'node-0'))).not.toBeNull()

    const typed = nodes.map((n, i) => ({
      ...n,
      inputPorts: [{ ...n.inputPorts[0], type: i === 2 ? 'image' : 'any' }],
      outputPorts: [{ ...n.outputPorts[0], type: 'text' }]
    }))
    expect(connectionProblem(typed, edges, join('node-0', 'node-2'))).toBe("Can't connect: a produces text, but c expects image.")
  })

  it('does not count a loop as a circle', () => {
    const base = chain('build', 'check')
    const back = { id: 'back', ...join('node-1', 'node-0') }
    const looped = withRule({ ...base, edges: [...defined(base.edges), back] }, 1, { loopBackEdgeId: 'back', maxIterations: 3 })
    const { nodes = [], edges = [] } = add(looped, 'ship')
    expect(loopBackEdgeIds(nodes)).toEqual(new Set(['back']))
    expect(connectionProblem(nodes, edges, join('node-0', defined(nodes.at(-1)).id))).toBeNull()
  })

  it('names what is missing', () => {
    const p = withGraph({
      steps: [
        { type: 'invoke-model', name: 'write', model: '' },
        { type: 'run-shell', name: 'write', command: 'true' }
      ]
    })
    expect(pipelineProblems(p, [])).toEqual(
      new Map([
        ['node-0', ['Another step has the same name', 'Choose a model']],
        ['node-1', ['Another step has the same name']]
      ])
    )
    expect(pipelineProblems(removeEdge(chain('a', 'b'), 'edge-0'), []).get('node-1')).toEqual(['Nothing is connected to its input'])
  })
})
