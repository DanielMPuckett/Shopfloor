import { describe, it, expect } from 'vitest'
import { titleFromDescription } from '../task-title'
import { relativeTime } from '../relative-time'

describe('titleFromDescription', () => {
  it('uses the first line that has text', () => {
    expect(titleFromDescription('\n  Fix the login page  \nIt fails on Safari.')).toBe('Fix the login page')
  })

  it('cuts a long line at a word', () => {
    const title = titleFromDescription('word '.repeat(40))
    expect(title.length).toBeLessThanOrEqual(80)
    expect(title).toMatch(/word…$/)
  })

  it('cuts a long line without spaces', () => {
    expect(titleFromDescription('x'.repeat(200))).toBe(`${'x'.repeat(79)}…`)
  })
})

describe('relativeTime', () => {
  const now = new Date(2026, 5, 15, 12, 0).getTime()

  it.each([
    [new Date(2026, 5, 15, 11, 59, 30), 'Just now'],
    [new Date(2026, 5, 15, 11, 55), '5 min ago'],
    [new Date(2026, 5, 15, 11, 0), '1 hour ago'],
    [new Date(2026, 5, 15, 2, 0), '10 hours ago'],
    [new Date(2026, 5, 14, 23, 0), 'Yesterday'],
    [new Date(2026, 5, 12, 23, 0), '3 days ago'],
    [new Date(2026, 5, 1), new Date(2026, 5, 1).toLocaleDateString()]
  ])('describes %s as %s', (time, expected) => {
    expect(relativeTime(time.getTime(), now)).toBe(expected)
  })
})
