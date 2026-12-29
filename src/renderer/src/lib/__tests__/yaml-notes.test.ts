import { describe, expect, it } from 'vitest'
import { gatesLine } from '../yaml-notes'

describe('gatesLine', () => {
  it('finds the old top-level section', () => {
    expect(gatesLine('version: 1\n\ngates:\n  after_spec: true\n')).toBe(3)
    expect(gatesLine('version: 1\r\ngates: {}\r\n')).toBe(2)
  })

  it('ignores a pipeline or step that is called gates', () => {
    expect(gatesLine('pipelines:\n  gates:\n    steps: []\n# gates: {}\n')).toBeNull()
  })
})
