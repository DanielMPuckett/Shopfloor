import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock providerRegistry — same pattern as pipeline-generator.test.ts, since
// `suggestLibraryContent` goes through the exact same registry.
vi.mock('../providers/registry', () => ({
  providerRegistry: {
    getStatuses: vi.fn(),
    get: vi.fn()
  }
}))

import { providerRegistry } from '../providers/registry'
import { suggestLibraryContent } from '../library/content-assistant'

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

describe('suggestLibraryContent (M2-10)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns a proposed content string on a successful call', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider('Revised skill content.'))

    const result = await suggestLibraryContent(
      'skill',
      'Original skill content.',
      'make it more specific',
      'anthropic/claude-sonnet-5-5'
    )

    expect(result.ok).toBe(true)
    expect(result.content).toBe('Revised skill content.')
    expect(result.message).toBeUndefined()
  })

  it('strips a markdown fence the model wraps plain text in anyway', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider('```\nFenced content.\n```'))

    const result = await suggestLibraryContent('prompt', '', 'draft a prompt', 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(true)
    expect(result.content).toBe('Fenced content.')
  })

  it('never applies anything itself — it only ever returns a proposal, not a saved result', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider('Proposed persona voice.'))

    const result = await suggestLibraryContent('persona', 'Old voice.', 'make it warmer', 'anthropic/claude-sonnet-5-5')

    // The function's return shape has no side-effecting fields (no copyId,
    // no "applied" flag) — callers must take a separate, explicit action
    // (library:update-local-copy) to persist `content`. This is the approval
    // gate's backend half: the function itself cannot apply anything.
    expect(Object.keys(result).sort()).toEqual(['content', 'ok'])
  })

  it('falls back gracefully when no provider is configured', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: false, checkedAt: Date.now() }])

    const result = await suggestLibraryContent('skill', 'content', 'change it', 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.content).toBeUndefined()
    expect(result.message).toMatch(/no.*provider.*configured/i)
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

    const result = await suggestLibraryContent('skill', 'content', 'change it', 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/suggestion failed/i)
  })

  it('falls back gracefully when the model returns an empty response', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider('   '))

    const result = await suggestLibraryContent('skill', 'content', 'change it', 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/empty suggestion/i)
  })
})
