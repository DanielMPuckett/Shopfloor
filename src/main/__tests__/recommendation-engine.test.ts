import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'
import {
  dismissRecommendation,
  getRecommendations,
  insertRecommendationIfNew,
  listRecommendations,
  type Recommendation
} from '../game/recommendation-engine'
import type { WaveStep } from '../../shared/ipc-types'
import type { Pipeline } from '../../shared/pipeline-types'

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))

function makeStep(overrides: Partial<WaveStep> = {}): WaveStep {
  return {
    id: crypto.randomUUID(),
    runId: 'r1',
    stepName: 'invoke-spec',
    stepType: 'invoke-model',
    status: 'complete',
    inputTokens: 500,
    outputTokens: 100,
    durationMs: 3000,
    startedAt: Date.now(),
    completedAt: Date.now(),
    ...overrides,
  }
}

const BASE_PIPELINE: Pipeline = {
  steps: [
    { type: 'invoke-model', name: 'invoke-spec', model: 'anthropic/claude-opus-5-6', prompt: '' }
  ]
}

const CHEAP_PIPELINE: Pipeline = {
  steps: [
    { type: 'invoke-model', name: 'invoke-spec', model: 'anthropic/claude-haiku-5-5', prompt: '' }
  ]
}

const MULTI_STEP_PIPELINE: Pipeline = {
  steps: [
    { type: 'invoke-model', name: 'invoke-spec', model: 'anthropic/claude-opus-5-6', prompt: '' },
    { type: 'run-tests', name: 'test', command: 'pnpm test' }
  ]
}

describe('getRecommendations', () => {
  it('returns [] for empty waveSteps', () => {
    expect(getRecommendations([], BASE_PIPELINE)).toEqual([])
  })

  it('returns [] when fewer than 3 wave steps for a step', () => {
    const steps = [
      makeStep({ runId: 'r1' }),
      makeStep({ runId: 'r2' }),
    ]
    expect(getRecommendations(steps, BASE_PIPELINE)).toEqual([])
  })

  it('returns [] when pipeline has no invoke-model steps', () => {
    const steps = [
      makeStep({ runId: 'r1' }),
      makeStep({ runId: 'r2' }),
      makeStep({ runId: 'r3' }),
    ]
    const shellPipeline: Pipeline = {
      steps: [{ type: 'run-shell', name: 'invoke-spec', command: 'echo hi' }]
    }
    expect(getRecommendations(steps, shellPipeline)).toEqual([])
  })

  it('returns model_swap suggestion for 3+ waves using a top-tier model', () => {
    const steps = [
      makeStep({ runId: 'r1' }),
      makeStep({ runId: 'r2' }),
      makeStep({ runId: 'r3' }),
    ]
    const recs = getRecommendations(steps, BASE_PIPELINE)
    const swap = recs.find((r) => r.suggestionType === 'model_swap')
    expect(swap).toBeDefined()
    expect(swap?.stepName).toBe('invoke-spec')
    expect((swap?.actionPayload as { currentModel: string }).currentModel).toContain('claude-opus')
    expect((swap?.actionPayload as { suggestedModel: string }).suggestedModel).toContain('claude-sonnet')
  })

  it('does NOT return model_swap for a cheap model', () => {
    const steps = [
      makeStep({ runId: 'r1' }),
      makeStep({ runId: 'r2' }),
      makeStep({ runId: 'r3' }),
    ]
    const recs = getRecommendations(steps, CHEAP_PIPELINE)
    expect(recs.find((r) => r.suggestionType === 'model_swap')).toBeUndefined()
  })

  it('returns output_caching for steps with CV < 5% input tokens', () => {
    // Very consistent input tokens → low CV
    const steps = [
      makeStep({ runId: 'r1', inputTokens: 1000 }),
      makeStep({ runId: 'r2', inputTokens: 1001 }),
      makeStep({ runId: 'r3', inputTokens: 999 }),
    ]
    const recs = getRecommendations(steps, CHEAP_PIPELINE)
    const caching = recs.find((r) => r.suggestionType === 'output_caching')
    expect(caching).toBeDefined()
    expect(caching?.stepName).toBe('invoke-spec')
  })

  it('does NOT return output_caching for highly variable input tokens', () => {
    const steps = [
      makeStep({ runId: 'r1', inputTokens: 100 }),
      makeStep({ runId: 'r2', inputTokens: 500 }),
      makeStep({ runId: 'r3', inputTokens: 2000 }),
    ]
    const recs = getRecommendations(steps, CHEAP_PIPELINE)
    expect(recs.find((r) => r.suggestionType === 'output_caching')).toBeUndefined()
  })

  it('returns context_window suggestion for output_tokens consistently < 30% of 4096', () => {
    const steps = [
      makeStep({ runId: 'r1', outputTokens: 100 }),
      makeStep({ runId: 'r2', outputTokens: 120 }),
      makeStep({ runId: 'r3', outputTokens: 80 }),
    ]
    // avg = 100, ratio = 100/4096 ≈ 2.4% < 30%
    const recs = getRecommendations(steps, CHEAP_PIPELINE)
    const ctx = recs.find((r) => r.suggestionType === 'context_window')
    expect(ctx).toBeDefined()
    expect(ctx?.stepName).toBe('invoke-spec')
  })

  it('does NOT return context_window when output_tokens are large', () => {
    const steps = [
      makeStep({ runId: 'r1', outputTokens: 2000 }),
      makeStep({ runId: 'r2', outputTokens: 1800 }),
      makeStep({ runId: 'r3', outputTokens: 2100 }),
    ]
    const recs = getRecommendations(steps, CHEAP_PIPELINE)
    expect(recs.find((r) => r.suggestionType === 'context_window')).toBeUndefined()
  })

  it('only analyses invoke-model steps, not run-tests in multi-step pipeline', () => {
    const steps = [
      makeStep({ runId: 'r1', stepName: 'invoke-spec' }),
      makeStep({ runId: 'r2', stepName: 'invoke-spec' }),
      makeStep({ runId: 'r3', stepName: 'invoke-spec' }),
      makeStep({ runId: 'r1', stepName: 'test', stepType: 'run-tests', inputTokens: null, outputTokens: null }),
      makeStep({ runId: 'r2', stepName: 'test', stepType: 'run-tests', inputTokens: null, outputTokens: null }),
      makeStep({ runId: 'r3', stepName: 'test', stepType: 'run-tests', inputTokens: null, outputTokens: null }),
    ]
    const recs = getRecommendations(steps, MULTI_STEP_PIPELINE)
    expect(recs.every((r) => r.stepName === 'invoke-spec')).toBe(true)
  })
})

describe('a dismissed recommendation', () => {
  let db: Database.Database
  beforeEach(() => {
    db = getDatabase(':memory:')
  })
  afterEach(() => db.close())

  /** What a run leaves behind, given the steps so far. */
  const afterRun = (pipeline: Pipeline, step: Partial<WaveStep> = {}): Recommendation[] => {
    const recs = getRecommendations([1, 2, 3].map((n) => makeStep({ runId: `r${n}`, ...step })), pipeline)
    for (const rec of recs) insertRecommendationIfNew(db, 'p', rec)
    return recs
  }
  const open = (): string[] => listRecommendations(db, 'p').map((r) => r.suggestionType).sort()
  const dismissAll = (): void => listRecommendations(db, 'p').forEach((r) => dismissRecommendation(db, r.id))

  it('stays dismissed after another run, also when averages moved a little', () => {
    afterRun(BASE_PIPELINE)
    expect(open()).toEqual(['context_window', 'model_swap', 'output_caching'])
    dismissAll()
    afterRun(BASE_PIPELINE, { inputTokens: 650, outputTokens: 130 })
    expect(open()).toEqual([])
  })

  it('is stored once while it is open', () => {
    const [rec] = afterRun(BASE_PIPELINE)
    expect(insertRecommendationIfNew(db, 'p', rec)).toBe(false)
    afterRun(BASE_PIPELINE)
    expect(open()).toHaveLength(3)
  })

  it('comes back when the facts clearly changed, and says so', () => {
    afterRun(BASE_PIPELINE)
    dismissAll()
    const other: Pipeline = { steps: [{ type: 'invoke-model', name: 'invoke-spec', model: 'openai/gpt-4o', prompt: '' }] }
    afterRun(other, { inputTokens: 1500 })
    expect(open()).toEqual(['model_swap', 'output_caching'])
    const said = listRecommendations(db, 'p').map((r) => r.description).join(' ')
    expect(said).toContain('You dismissed this before. Since then, the model changed from anthropic/claude-opus-5-6 to openai/gpt-4o.')
    expect(said).toContain('the average input went from 500 to 1500 tokens')

    dismissAll()
    afterRun(other, { inputTokens: 1500 })
    expect(open()).toEqual([])
  })
})
