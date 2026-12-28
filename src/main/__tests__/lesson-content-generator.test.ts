import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock providerRegistry — same pattern as pipeline-generator.test.ts, since
// `generateLessonContentFromDescription` goes through the exact same
// registry/call shape as `generatePipelineFromDescription`.
vi.mock('../providers/registry', () => ({
  providerRegistry: {
    getStatuses: vi.fn(),
    get: vi.fn()
  }
}))

import { providerRegistry } from '../providers/registry'
import { generateLessonContentFromDescription } from '../courses/lesson-content-generator'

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

const VALID_BLOCKS = [
  { kind: 'text', textBody: 'What is a variable?' },
  { kind: 'code-task' },
  {
    kind: 'quiz',
    questions: [
      {
        questionType: 'multiple-choice',
        prompt: 'Which keyword declares a variable?',
        options: [
          { id: 'a', text: 'let' },
          { id: 'b', text: 'banana' }
        ],
        correctOptionId: 'a'
      },
      {
        questionType: 'open-ended',
        prompt: 'Explain what a loop does',
        expectedAnswer: 'Repeats a block of code'
      }
    ]
  }
]

describe('generateLessonContentFromDescription (M6-12)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns the exact LessonBlockInput[] shape saveLessonBlocks already accepts, on success', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider(JSON.stringify(VALID_BLOCKS)))

    const result = await generateLessonContentFromDescription(
      'Variables, loops, and a quiz',
      'Complete beginners',
      'anthropic/claude-sonnet-5-5'
    )

    expect(result.ok).toBe(true)
    expect(result.blocks).toHaveLength(3)
    expect(result.blocks?.[0]).toEqual({ kind: 'text', textBody: 'What is a variable?' })
    expect(result.blocks?.[1]).toEqual({ kind: 'code-task' })
    expect(result.blocks?.[2].kind).toBe('quiz')
    expect(result.blocks?.[2].questions).toHaveLength(2)
  })

  it('handles markdown-fenced JSON from the model', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider('```json\n' + JSON.stringify(VALID_BLOCKS) + '\n```'))

    const result = await generateLessonContentFromDescription('Variables and loops', undefined, 'anthropic/claude-sonnet-5-5')
    expect(result.ok).toBe(true)
    expect(result.blocks).toHaveLength(3)
  })

  it('works with no "audience" provided (optional field)', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    const provider = makeProvider(JSON.stringify(VALID_BLOCKS))
    mockGetProvider.mockReturnValue(provider)

    const result = await generateLessonContentFromDescription('Variables and loops', undefined, 'anthropic/claude-sonnet-5-5')
    expect(result.ok).toBe(true)
  })

  it('falls back gracefully (never throws) when no provider is configured', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: false, checkedAt: Date.now() }])

    const result = await generateLessonContentFromDescription('Variables and loops', undefined, 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.blocks).toBeUndefined()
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

    const result = await generateLessonContentFromDescription('Variables and loops', undefined, 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/lesson content generation failed/i)
  })

  it('falls back gracefully when the response is not valid JSON', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider('not json at all'))

    const result = await generateLessonContentFromDescription('Variables and loops', undefined, 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.message).toBeTypeOf('string')
  })

  it('falls back gracefully when the model returns no blocks', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider(JSON.stringify([])))

    const result = await generateLessonContentFromDescription('Variables and loops', undefined, 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/did not return any usable lesson content/i)
  })

  it('falls back gracefully when a block is malformed (e.g. a multiple-choice question missing its options)', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    const malformed = [
      {
        kind: 'quiz',
        questions: [{ questionType: 'multiple-choice', prompt: 'Pick one', correctOptionId: 'a' }]
      }
    ]
    mockGetProvider.mockReturnValue(makeProvider(JSON.stringify(malformed)))

    const result = await generateLessonContentFromDescription('A quiz', undefined, 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/malformed lesson content/i)
  })
})
