import { describe, expect, it } from 'vitest'
import { withGraph } from '../pipeline-graph'
import { describeRule, NEW_RULE, removeRule, ruleTargets, saveRule, settingsFromDraft, settingsOf, type RuleSettings } from '../pipeline-rules'
import type { PipelineData } from '../pipeline-types'
import { defined } from '../testing/defined'

const chain = (...names: string[]): PipelineData =>
  withGraph({ steps: names.map((name) => ({ type: 'run-shell', name, command: name })) })
const rulesOf = (p: PipelineData, at: number): string[] => {
  const nodes = defined(p.nodes)
  return nodes[at].rules.map((r) => describeRule(r, nodes, defined(p.edges)))
}
const goBack: RuleSettings = { ...NEW_RULE, otherwise: 'go-back', targetNodeId: 'node-0', times: 2 }

describe('saveRule', () => {
  it('makes a loop with its own connection', () => {
    const p = saveRule(chain('build', 'test', 'ship'), 'node-1', goBack)
    expect(rulesOf(p, 1)).toEqual(['If it fails, go back to build, 2 times at most.'])
    expect(defined(p.edges)).toHaveLength(3)
    expect(settingsOf(defined(p.nodes)[1].rules[0], defined(p.edges))).toMatchObject(goBack)
  })

  it('makes a branch to another step, and leaves the normal way alone', () => {
    const p = saveRule(chain('a', 'b', 'help'), 'node-0', { ...NEW_RULE, tier: 'locked', otherwise: 'go-to', targetNodeId: 'node-2' })
    expect(rulesOf(p, 0)).toEqual(['If it fails, go to help.'])
    expect(defined(p.edges).map((e) => `${e.sourceNodeId}>${e.targetNodeId}`)).toEqual(['node-0>node-1', 'node-1>node-2', 'node-0>node-2'])
  })

  it('changes a rule in place, without leaving its old connection behind', () => {
    const before = saveRule(saveRule(chain('a', 'b'), 'node-1', goBack), 'node-1', { ...NEW_RULE, check: 'person', text: 'Looks right' })
    const id = defined(before.nodes)[1].rules[0].id
    const p = saveRule(before, 'node-1', { ...NEW_RULE, check: 'grade', threshold: 'A', tier: 'recommended' }, id)
    expect(rulesOf(p, 1)).toEqual(['If quality is graded below A, only warn.', 'A person accepts the result, or the run stops.'])
    expect(defined(p.edges)).toHaveLength(1)
    expect(defined(p.nodes)[1].rules[1].text).toBe('Looks right')
  })

  it('refuses what is not finished', () => {
    expect(() => saveRule(chain('a', 'b'), 'node-0', { ...NEW_RULE, otherwise: 'go-to' })).toThrow('Choose a step')
    expect(() => saveRule(chain('a', 'b'), 'node-1', { ...goBack, times: Number.NaN })).toThrow('Enter how many times')
  })
})

it('removeRule takes its connection with it', () => {
  const p = saveRule(chain('a', 'b'), 'node-1', goBack)
  expect(removeRule(p, 'node-1', defined(p.nodes)[1].rules[0].id)).toEqual(chain('a', 'b'))
})

it('ruleTargets offers earlier steps to go back to, and the others to go to', () => {
  const { nodes = [], edges = [] } = chain('a', 'b', 'c')
  const names = (otherwise: RuleSettings['otherwise']): string[] => ruleTargets(nodes, edges, 'node-1', otherwise).map((n) => n.name)
  expect(names('go-back')).toEqual(['a', 'b'])
  expect(names('go-to')).toEqual(['c'])
})

it('settingsFromDraft keeps the choices the sentence says nothing about', () => {
  const check = { kind: 'fallback', tier: 'overridable', governanceScope: 'both', condition: { source: 'grade', dimension: 'security', threshold: 'A-' } } as const
  const settings = settingsFromDraft({ instructionText: 'Security must be graded A', check, reasoning: '' }, goBack)
  expect(settings).toMatchObject({ check: 'grade', dimension: 'security', threshold: 'A', otherwise: 'go-back' })
  expect(settingsFromDraft({ instructionText: 'Be kind', check: null, reasoning: '' }, NEW_RULE)).toMatchObject({ check: 'person', text: 'Be kind' })
})
