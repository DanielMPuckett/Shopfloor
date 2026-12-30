import { describe, it, expect } from 'vitest'
import {
  asksAgentFor,
  connectionProblem,
  insertStep,
  loopBackEdgeIds,
  pipelineProblems,
  removeEdge,
  removeStep,
  replaceStep,
  withGraph
} from '../pipeline-graph'
import { toolPorts } from '../tools'
import type { GraphNode, PipelineData, PipelineStep, Port, Rule } from '../pipeline-types'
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

describe('tools as steps', () => {
  const check: PipelineStep = { type: 'custom', name: 'check', exec: 'shopfloor tool work-board-and-backlog check-ready' }
  /** The connections as "a.port>b.port". */
  const ports = (p: PipelineData): string[] => {
    const name = (id: string): string | undefined => p.nodes?.find((n) => n.id === id)?.name
    return defined(p.edges).map((e) => `${name(e.sourceNodeId)}.${e.sourcePortId}>${name(e.targetNodeId)}.${e.targetPortId}`)
  }
  /** A tool that isn't built yet, as a node that is already there. */
  const drawn = (id: string, accepts: string[], produces: string[]): GraphNode => ({
    id,
    name: id,
    step: step(id),
    rules: [],
    ...toolPorts({ id, name: id, accepts, produces })
  })
  const joined = (nodes: GraphNode[], ...edges: string[]): PipelineData =>
    withGraph({
      steps: [],
      nodes,
      edges: edges.map((id) => {
        const [from, to] = id.split('>').map((end) => end.split('.'))
        return { id, sourceNodeId: from[0], sourcePortId: from[1], targetNodeId: to[0], targetPortId: to[1] }
      }),
      entryPoints: []
    })
  const agent: PipelineStep = { type: 'invoke-model', name: 'agent', model: 'x' }

  it('get a port for each type they take and make, and the task first', () => {
    const p = insertStep(chain('a'), check).pipeline
    const node = defined(p.nodes)[1]
    expect(node.inputPorts.map((port) => port.type)).toEqual(['task', 'any'])
    expect(node.outputPorts.map((port) => port.type)).toEqual(['task'])
  })

  it('go between two steps, with the ports that fit', () => {
    const p = insertStep(chain('a', 'b'), check, { where: 'after', nodeId: 'node-0' }).pipeline
    expect(ports(p)).toEqual(['check.out-task>b.in', 'a.out>check.in-any'])
  })

  it('leave a step joined to what it needs when they can’t make it', () => {
    const p = insertStep(joined([drawn('draw', [], ['circuit']), drawn('simulate', ['circuit'], [])], 'draw.out-circuit>simulate.in-circuit'), check, {
      where: 'after',
      nodeId: 'draw'
    }).pipeline
    expect(ports(p)).toEqual(['draw.out-circuit>simulate.in-circuit', 'draw.out-circuit>check.in-any'])
  })

  it('are joined the way the person chose', () => {
    const p = insertStep(joined([drawn('draw', [], ['circuit'])]), check, { where: 'after', nodeId: 'draw', join: { from: 'out-circuit', to: 'in-any' } }).pipeline
    expect(ports(p)).toEqual(['draw.out-circuit>check.in-any'])
  })

  it('run beside another step on the same input', () => {
    const p = insertStep(chain('a', 'b', 'c'), check, { where: 'beside', nodeId: 'node-1' }).pipeline
    expect(ports(p)).toEqual(expect.arrayContaining(['a.out>check.in-any', 'check.out-task>c.in']))
  })

  it('stay joined by the task when a step between them goes', () => {
    const p = joined([drawn('draw', [], ['circuit']), drawn('simulate', ['circuit'], ['waveform']), drawn('scope', ['waveform'], [])], 'draw.out-circuit>simulate.in-circuit', 'simulate.out-waveform>scope.in-waveform')
    expect(ports(removeStep(p, 'simulate'))).toEqual(['draw.out-task>scope.in-task'])
  })

  it('make an agent before them return the type they need', () => {
    const from: Port = { id: 'out', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }
    const to = { ...from, id: 'in', type: 'circuit' }
    expect(asksAgentFor(agent, from, to)).toBe(true)
    expect(asksAgentFor(agent, from, { ...to, type: 'task' })).toBe(false)
    expect(asksAgentFor(agent, from, { ...to, type: 'text' })).toBe(false)
    expect(asksAgentFor(step('a'), from, to)).toBe(false)
  })

  it('say what stops them from running', () => {
    const problems = (exec: string): string[] => [...pipelineProblems(withGraph({ steps: [{ type: 'custom', name: 'a', exec }] }), []).values()].flat()
    expect(problems('shopfloor tool work-board-and-backlog check-ready')).toEqual([])
    expect(problems('shopfloor tool work-board-and-backlog fly')).toEqual(['Work board and backlog can\'t do "fly"'])
    expect(problems('shopfloor tool nothing fly')).toEqual(['Shopfloor has no tool "nothing" yet'])
  })
})
