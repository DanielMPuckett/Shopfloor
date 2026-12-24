import { describe, it, expect } from 'vitest'
import { supportsToolCalling } from '../providers/tool-calling'

describe('supportsToolCalling', () => {
  it('returns true for known tool-calling-capable Ollama models', () => {
    expect(supportsToolCalling('llama3.1')).toBe(true)
    expect(supportsToolCalling('llama3.1:8b')).toBe(true)
    expect(supportsToolCalling('qwen2.5-coder')).toBe(true)
    expect(supportsToolCalling('ollama/mistral')).toBe(true)
  })

  it('returns false for a vision-only model', () => {
    expect(supportsToolCalling('llava')).toBe(false)
  })

  it('returns false for an unknown/future model, conservatively', () => {
    expect(supportsToolCalling('some-future-model:9b')).toBe(false)
  })
})
