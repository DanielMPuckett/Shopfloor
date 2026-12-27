import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock providerRegistry — same pattern as critic-agent.test.ts, since
// `generatePipelineFromDescription` goes through the exact same registry.
vi.mock('../providers/registry', () => ({
  providerRegistry: {
    getStatuses: vi.fn(),
    get: vi.fn()
  }
}))

import { providerRegistry } from '../providers/registry'
import { generatePipelineFromDescription } from '../pipeline/pipeline-generator'

const mockGetStatuses = vi.mocked(providerRegistry.getStatuses)
const mockGetProvider = vi.mocked(providerRegistry.get)

function makeProvider(response: string) {
  return {
    name: 'mock',
    execute: async function* () {
      yield { type: 'token' as const, content: response, timestamp: Date.now() }
    }
  } as unknown as ReturnType<typeof providerRegistry.get>
}

const VALID_GRAPH = {
  nodes: [
    {
      id: 'n1',
      name: 'implement',
      step: { type: 'invoke-model', name: 'implement', model: 'anthropic/claude-sonnet-5-5' },
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      outputPorts: [{ id: 'out', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: []
    },
    {
      id: 'n2',
      name: 'test',
      step: { type: 'run-tests', name: 'test' },
      inputPorts: [{ id: 'in', type: 'any', minItems: 1, maxItems: null, allowsMixedTypes: true }],
      outputPorts: [{ id: 'out', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: []
    }
  ],
  edges: [{ id: 'e1', sourceNodeId: 'n1', sourcePortId: 'out', targetNodeId: 'n2', targetPortId: 'in' }],
  entryPoints: [{ id: 'entry', kind: 'manual', targetNodeId: 'n1' }]
}

describe('generatePipelineFromDescription (M2-06)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns a real, validated, editable graph pipeline on a successful generation', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider(JSON.stringify(VALID_GRAPH)))

    const result = await generatePipelineFromDescription(
      'implement the ticket, then run tests',
      'anthropic/claude-sonnet-5-5'
    )

    expect(result.ok).toBe(true)
    expect(result.pipeline?.nodes).toHaveLength(2)
    expect(result.pipeline?.edges).toHaveLength(1)
    expect(result.pipeline?.entryPoints).toHaveLength(1)
    expect(result.pipeline?.steps.map((s) => s.type)).toEqual(['invoke-model', 'run-tests'])
  })

  it('handles markdown-fenced JSON from the model', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider('```json\n' + JSON.stringify(VALID_GRAPH) + '\n```'))

    const result = await generatePipelineFromDescription('implement then test', 'anthropic/claude-sonnet-5-5')
    expect(result.ok).toBe(true)
    expect(result.pipeline?.nodes).toHaveLength(2)
  })

  it('falls back gracefully (never throws, never auto-builds) when no provider is configured', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: false, checkedAt: Date.now() }])

    const result = await generatePipelineFromDescription('implement the ticket', 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.pipeline).toBeUndefined()
    expect(result.message).toMatch(/no.*provider.*configured/i)
    // The provider was never actually called — no credential/online check
    // means no attempt to call out, consistent with "no provider configured".
    expect(mockGetProvider).not.toHaveBeenCalled()
  })

  it('falls back gracefully when the provider call throws', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue({
      name: 'mock',
      execute: async function* () {
        throw new Error('network error')
        // eslint-disable-next-line no-unreachable
        yield { type: 'token' as const, content: '', timestamp: Date.now() }
      }
    } as unknown as ReturnType<typeof providerRegistry.get>)

    const result = await generatePipelineFromDescription('implement the ticket', 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.pipeline).toBeUndefined()
    expect(result.message).toMatch(/pipeline generation failed/i)
  })

  it('falls back gracefully when the response is not valid JSON', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider('this is not json at all'))

    const result = await generatePipelineFromDescription('implement the ticket', 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.message).toBeTypeOf('string')
  })

  it('falls back gracefully when the graph has no nodes', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider(JSON.stringify({ nodes: [], edges: [], entryPoints: [] })))

    const result = await generatePipelineFromDescription('implement the ticket', 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/did not return a usable pipeline/i)
  })

  it('falls back gracefully when an entry point targets a node that does not exist', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    const badGraph = { ...VALID_GRAPH, entryPoints: [{ id: 'entry', kind: 'manual', targetNodeId: 'does-not-exist' }] }
    mockGetProvider.mockReturnValue(makeProvider(JSON.stringify(badGraph)))

    const result = await generatePipelineFromDescription('implement the ticket', 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/unknown node/i)
  })

  it('falls back gracefully when an edge connects incompatible port types (fails the shared validateGraphEdges pass)', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    const incompatibleGraph = {
      nodes: [
        {
          id: 'n1',
          name: 'a',
          step: { type: 'invoke-model', name: 'a', model: 'anthropic/claude-sonnet-5-5' },
          inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
          outputPorts: [{ id: 'out', type: 'text', minItems: 0, maxItems: null, allowsMixedTypes: true }],
          rules: []
        },
        {
          id: 'n2',
          name: 'b',
          step: { type: 'run-tests', name: 'b' },
          inputPorts: [{ id: 'in', type: 'image', minItems: 1, maxItems: null, allowsMixedTypes: true }],
          outputPorts: [{ id: 'out', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
          rules: []
        }
      ],
      edges: [{ id: 'e1', sourceNodeId: 'n1', sourcePortId: 'out', targetNodeId: 'n2', targetPortId: 'in' }],
      entryPoints: [{ id: 'entry', kind: 'manual', targetNodeId: 'n1' }]
    }
    mockGetProvider.mockReturnValue(makeProvider(JSON.stringify(incompatibleGraph)))

    const result = await generatePipelineFromDescription('implement the ticket', 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/incompatible port types/i)
  })
})
