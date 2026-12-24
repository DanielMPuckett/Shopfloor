import { describe, it, expect } from 'vitest'
import { supportsVision } from '../providers/vision'

describe('supportsVision', () => {
  it('returns true for current Claude models', () => {
    expect(supportsVision('claude-opus-5-5')).toBe(true)
    expect(supportsVision('claude-sonnet-5-5')).toBe(true)
    expect(supportsVision('claude-haiku-5-5')).toBe(true)
    expect(supportsVision('anthropic/claude-sonnet-5-5')).toBe(true)
  })

  it('returns true for vision-tuned Ollama models', () => {
    expect(supportsVision('llava')).toBe(true)
    expect(supportsVision('llava:13b')).toBe(true)
    expect(supportsVision('ollama/llava')).toBe(true)
    expect(supportsVision('bakllava')).toBe(true)
  })

  it('returns false for a non-vision model', () => {
    expect(supportsVision('ollama/llama3.1:8b')).toBe(false)
    expect(supportsVision('mistral')).toBe(false)
  })

  it('conservatively returns false for an unknown model', () => {
    expect(supportsVision('some-future-model-nobody-has-heard-of')).toBe(false)
    expect(supportsVision('anthropic/claude-future-9000')).toBe(false)
  })
})
