import { describe, it, expect } from 'vitest'
import { classifyRuleText, buildRuleFromDraft, mergeInstructionIntoStep, UnroutableCheckError } from '../pipeline/rule-authoring'
import type { GraphNode, Edge } from '@shared/pipeline-types'
import { validateRule } from '@shared/pipeline-graph'

function makeNode(id: string, step: GraphNode['step'] = { type: 'invoke-model', name: 'implement', model: 'anthropic/claude-sonnet-5-5' }): GraphNode {
  return {
    id,
    name: 'node',
    step,
    inputPorts: [],
    outputPorts: [],
    rules: []
  }
}

describe('classifyRuleText — happy paths (a concrete check can be derived)', () => {
  it('classifies a test-pass sentence into a run-tests exit-code check', () => {
    const draft = classifyRuleText('All unit tests must pass before merging.', { nodeId: 'node-0' })

    expect(draft.instructionText).toBe('All unit tests must pass before merging.')
    expect(draft.check).toEqual({
      kind: 'fallback',
      tier: 'overridable',
      governanceScope: 'both',
      condition: { source: 'exit-code', expectedExitCode: 0 }
    })
    expect(draft.reasoning).toMatch(/test/i)
    expect(draft.reasoning).toMatch(/exit-code/i)
  })

  it('classifies a grading-rubric sentence into a grade-threshold check, extracting dimension and letter', () => {
    const draft = classifyRuleText('The security grade must be at least a B.', { nodeId: 'node-0' })

    expect(draft.check).toEqual({
      kind: 'fallback',
      tier: 'overridable',
      governanceScope: 'both',
      condition: { source: 'grade', dimension: 'security', threshold: 'B' }
    })
    expect(draft.reasoning).toMatch(/grade/i)
    expect(draft.reasoning).toMatch(/"B"/)
  })

  it('defaults the grade dimension to "overall" when none is named', () => {
    const draft = classifyRuleText('Score at least a B- on this step.', { nodeId: 'node-0' })

    expect(draft.check).toMatchObject({ condition: { source: 'grade', dimension: 'overall', threshold: 'B-' } })
  })

  it('classifies a lint/static-analysis sentence into a generic pass/fail check', () => {
    const draft = classifyRuleText('There must be no eslint errors in changed files.', { nodeId: 'node-0' })

    expect(draft.check).toEqual({
      kind: 'fallback',
      tier: 'overridable',
      governanceScope: 'both',
      condition: { source: 'check' }
    })
    expect(draft.reasoning).toMatch(/static-analysis/i)
  })
})

describe('classifyRuleText — ambiguous/judgment-call path', () => {
  it('routes a subjective sentence with no checkable keywords to a judgment call', () => {
    const draft = classifyRuleText('The code should feel clean and well organized.', { nodeId: 'node-0' })

    expect(draft.check).toBeNull()
    expect(draft.reasoning).toMatch(/judgment call/i)
    expect(draft.reasoning).not.toMatch(/black box/i)
  })

  it('is inspectable: reasoning explains why, not just the verdict, for every path', () => {
    const sentences = [
      'All tests must pass.',
      'Grade must be at least an A.',
      'No lint errors allowed.',
      'Use good judgment about naming.'
    ]
    for (const sentence of sentences) {
      const draft = classifyRuleText(sentence, { nodeId: 'node-0' })
      expect(draft.reasoning.length).toBeGreaterThan(10)
    }
  })

  it('never fabricates a check for an unrecognized sentence — check is strictly null, not a guess', () => {
    const draft = classifyRuleText('Make sure this is appropriate.', { nodeId: 'node-0' })
    expect(draft.check).toBeNull()
  })
})

describe('buildRuleFromDraft', () => {
  it('builds an explicit judgment-call marker (not a silent no-op) when check is null', () => {
    const node = makeNode('node-0')
    const rule = buildRuleFromDraft(null, node, [])

    expect(rule.kind).toBe('judgment-call')
    expect(rule.id).toBeTruthy()
    expect(rule.condition).toBeUndefined()
    // A judgment-call rule must pass the shared validator with no edges/condition required.
    expect(validateRule(rule)).toEqual([])
  })

  it('wires a concrete check to the node\'s outbound edge as fallbackEdgeId', () => {
    const node = makeNode('node-0')
    const edges: Edge[] = [{ id: 'edge-0', sourceNodeId: 'node-0', sourcePortId: 'out', targetNodeId: 'node-1', targetPortId: 'in' }]
    const rule = buildRuleFromDraft(
      { kind: 'fallback', tier: 'overridable', governanceScope: 'both', condition: { source: 'exit-code', expectedExitCode: 0 } },
      node,
      edges
    )

    expect(rule.kind).toBe('fallback')
    expect(rule.fallbackEdgeId).toBe('edge-0')
    expect(validateRule(rule)).toEqual([])
  })

  it('throws UnroutableCheckError rather than saving an invalid rule when the node has no outbound edge', () => {
    const node = makeNode('node-0')
    expect(() =>
      buildRuleFromDraft(
        { kind: 'fallback', tier: 'overridable', governanceScope: 'both', condition: { source: 'check' } },
        node,
        []
      )
    ).toThrow(UnroutableCheckError)
  })
})

describe('mergeInstructionIntoStep', () => {
  it('appends the instruction to an invoke-model step\'s system_prompt', () => {
    const step = makeNode('node-0').step
    const merged = mergeInstructionIntoStep(step, 'Always write tests first.')
    expect(merged).toMatchObject({ type: 'invoke-model', system_prompt: 'Always write tests first.' })
  })

  it('appends onto an existing system_prompt rather than overwriting it', () => {
    const step = { type: 'invoke-model' as const, name: 'implement', model: 'm', system_prompt: 'Be concise.' }
    const merged = mergeInstructionIntoStep(step, 'Always write tests first.')
    expect(merged).toMatchObject({ system_prompt: 'Be concise.\nAlways write tests first.' })
  })

  it('leaves a step with no prompt-carrying field unchanged', () => {
    const step = { type: 'run-tests' as const, name: 'verify' }
    const merged = mergeInstructionIntoStep(step, 'Always write tests first.')
    expect(merged).toEqual(step)
  })
})
