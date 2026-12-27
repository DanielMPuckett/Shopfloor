import { describe, it, expect } from 'vitest'
import { computeLineDiff } from '../library/lineDiff'

describe('computeLineDiff', () => {
  it('returns all "same" lines for identical text', () => {
    const diff = computeLineDiff('a\nb\nc', 'a\nb\nc')
    expect(diff.every((l) => l.type === 'same')).toBe(true)
    expect(diff.map((l) => l.text)).toEqual(['a', 'b', 'c'])
  })

  it('marks an added line as "add" and keeps unrelated lines "same"', () => {
    const diff = computeLineDiff('a\nb', 'a\nb\nc')
    expect(diff).toEqual([
      { type: 'same', text: 'a' },
      { type: 'same', text: 'b' },
      { type: 'add', text: 'c' }
    ])
  })

  it('marks a removed line as "remove"', () => {
    const diff = computeLineDiff('a\nb\nc', 'a\nc')
    expect(diff).toEqual([
      { type: 'same', text: 'a' },
      { type: 'remove', text: 'b' },
      { type: 'same', text: 'c' }
    ])
  })

  it('represents a changed line as a remove followed by an add', () => {
    const diff = computeLineDiff('Check the diff for bugs.', 'Check the diff for correctness bugs.')
    expect(diff).toEqual([
      { type: 'remove', text: 'Check the diff for bugs.' },
      { type: 'add', text: 'Check the diff for correctness bugs.' }
    ])
  })

  it('handles drafting from empty content as entirely additions (plus the one empty starting line)', () => {
    const diff = computeLineDiff('', 'New line one.\nNew line two.')
    expect(diff.filter((l) => l.type === 'add').map((l) => l.text)).toEqual([
      'New line one.',
      'New line two.'
    ])
    // `''.split('\n')` is `['']`, a single empty line — it has nothing in
    // common with the drafted content, so it shows as one removed empty
    // line alongside the additions. Harmless for an empty starting textarea.
    expect(diff.filter((l) => l.type === 'remove')).toEqual([{ type: 'remove', text: '' }])
  })
})
