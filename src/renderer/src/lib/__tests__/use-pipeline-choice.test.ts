import { describe, expect, it } from 'vitest'
import { firstPipeline } from '../use-pipeline-choice'

describe('firstPipeline', () => {
  it('offers the wanted pipeline, then default, then any', () => {
    expect(firstPipeline(['default', 'fix'], 'fix')).toBe('fix')
    expect(firstPipeline(['fix', 'default'], 'renamed-since')).toBe('default')
    expect(firstPipeline(['fix', 'docs'], null)).toBe('fix')
  })
})
