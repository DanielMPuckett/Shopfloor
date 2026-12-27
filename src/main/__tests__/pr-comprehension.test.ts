import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock providerRegistry — same pattern as content-assistant.test.ts, since
// `generatePrComprehensionQuestion` goes through the exact same registry.
vi.mock('../providers/registry', () => ({
  providerRegistry: {
    getStatuses: vi.fn(),
    get: vi.fn()
  }
}))

// `getPullRequestDiff` hits the real GitHub API — mock it so the module's
// own decision logic (grading, pendingAnswers bookkeeping) is what's under
// test, not network behavior already covered by github.test.ts.
vi.mock('../integrations/github', () => ({
  getPullRequestDiff: vi.fn()
}))

import { providerRegistry } from '../providers/registry'
import { getPullRequestDiff } from '../integrations/github'
import { generatePrComprehensionQuestion, checkPrComprehensionAnswer } from '../integrations/pr-comprehension'

const mockGetStatuses = vi.mocked(providerRegistry.getStatuses)
const mockGetProvider = vi.mocked(providerRegistry.get)
const mockGetPullRequestDiff = vi.mocked(getPullRequestDiff)

function makeProvider(response: string) {
  return {
    name: 'mock',
    execute: async function* () {
      yield { type: 'token' as const, content: response, timestamp: Date.now() }
    }
  } as unknown as ReturnType<typeof providerRegistry.get>
}

const SAMPLE_FILES = [
  {
    filename: 'src/foo.ts',
    status: 'modified',
    additions: 3,
    deletions: 1,
    changes: 4,
    patch: '@@ -1,1 +1,3 @@\n-old\n+new\n+line'
  }
]

const VALID_QUESTION_JSON = JSON.stringify({
  prompt: 'What did this diff change?',
  choices: [
    { id: 'a', text: 'Added a new line' },
    { id: 'b', text: 'Deleted the file' },
    { id: 'c', text: 'Renamed a variable' }
  ],
  correctId: 'a'
})

async function generateValidQuestion() {
  mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
  mockGetProvider.mockReturnValue(makeProvider(VALID_QUESTION_JSON))
  mockGetPullRequestDiff.mockResolvedValue(SAMPLE_FILES)

  return generatePrComprehensionQuestion('owner/repo', 42, 'Fix the thing', 'anthropic/claude-sonnet-5-5')
}

describe('pr-comprehension (M3-09)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('passes a correct answer and reports correct: true', async () => {
    const generated = await generateValidQuestion()
    expect(generated.ok).toBe(true)
    if (!generated.ok || generated.question == null) throw new Error('expected a question')

    const result = checkPrComprehensionAnswer(generated.question.questionId, 'a')

    expect(result.ok).toBe(true)
    expect(result.correct).toBe(true)
  })

  it('blocks a wrong answer and consumes the entry so it cannot be re-checked', async () => {
    const generated = await generateValidQuestion()
    expect(generated.ok).toBe(true)
    if (!generated.ok || generated.question == null) throw new Error('expected a question')
    const { questionId } = generated.question

    const wrong = checkPrComprehensionAnswer(questionId, 'b')
    expect(wrong.ok).toBe(true)
    expect(wrong.correct).toBe(false)

    // Entry was consumed by the first check (right or wrong) — decision #2:
    // a retry must go through generatePrComprehensionQuestion again, never
    // re-check the same questionId.
    const repeat = checkPrComprehensionAnswer(questionId, 'a')
    expect(repeat.ok).toBe(false)
    expect(repeat.message).toMatch(/expired/i)
  })

  it('rejects a repeat-check of an unknown/already-consumed questionId', () => {
    const result = checkPrComprehensionAnswer('not-a-real-question-id', 'a')

    expect(result.ok).toBe(false)
    expect(result.correct).toBeUndefined()
    expect(result.message).toMatch(/expired/i)
  })

  it('rejects malformed model JSON and never registers a pendingAnswers entry', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider('not valid json at all'))
    mockGetPullRequestDiff.mockResolvedValue(SAMPLE_FILES)

    const result = await generatePrComprehensionQuestion('owner/repo', 42, 'Fix the thing', 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.question).toBeUndefined()
    expect(result.message).toMatch(/question generation failed/i)
  })

  it('rejects a well-formed-but-invalid question shape (missing correct choice)', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(
      makeProvider(
        JSON.stringify({
          prompt: 'What changed?',
          choices: [{ id: 'a', text: 'Something' }],
          correctId: 'z'
        })
      )
    )
    mockGetPullRequestDiff.mockResolvedValue(SAMPLE_FILES)

    const result = await generatePrComprehensionQuestion('owner/repo', 42, 'Fix the thing', 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/malformed question/i)
  })

  it('blocks with no provider configured, matching the hard-block decision', async () => {
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: false, checkedAt: Date.now() }])

    const result = await generatePrComprehensionQuestion('owner/repo', 42, 'Fix the thing', 'anthropic/claude-sonnet-5-5')

    expect(result.ok).toBe(false)
    expect(result.question).toBeUndefined()
    expect(result.message).toMatch(/no.*provider.*configured/i)
    expect(mockGetProvider).not.toHaveBeenCalled()
    expect(mockGetPullRequestDiff).not.toHaveBeenCalled()
  })
})
