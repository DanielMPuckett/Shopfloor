import { describe, expect, it } from 'vitest'
import { describeStart, fileMatcher, startProblem } from '../automatic-start'

describe('fileMatcher', () => {
  it.each([
    [undefined, 'any/file.txt', true],
    ['', 'any/file.txt', true],
    ['src/**/*.ts', 'src/a.ts', true],
    ['src/**/*.ts', 'src/deep/er/a.ts', true],
    ['src/**/*.ts', 'lib/src/a.ts', false],
    ['src/**/*.ts', 'src/a.tsx', false],
    ['src/*.ts', 'src/deep/a.ts', false],
    ['*.md', 'docs/deep/read.md', true],
    ['*.md', 'read.mdx', false],
    ['docs', 'docs/read.md', true],
    ['docs/', 'docs/read.md', true],
    ['./docs/api', 'docs/api/read.md', true],
    ['docs', 'docs2/read.md', false],
    ['src/*.{ts,tsx}, *.md', 'src/a.tsx', true],
    ['src/*.{ts,tsx}, *.md', 'b.md', true],
    ['src/*.{ts,tsx}, *.md', 'src/a.js', false],
    ['file?.txt', 'file1.txt', true],
    ['a.b', 'aXb', false],
    ['(a)[b]+$', 'x/(a)[b]+$', true],
    ['odd{', 'odd', true],
    ['odd}', 'odd}', true]
  ])('%s on %s is %s', (patterns, path, expected) => {
    expect(fileMatcher(patterns)(path)).toBe(expected)
  })
})

describe('an event', () => {
  const event = { id: 'e', kind: 'event', targetNodeId: 'a' } as const
  it('says what starts it', () => {
    expect(describeStart({ ...event, event: 'commit' })).toBe('a new commit')
    expect(describeStart({ ...event, event: 'file', files: '*.md' })).toBe('a change to *.md')
    expect(describeStart({ ...event, event: 'run' })).toBe('a finished run of another pipeline')
    expect(describeStart({ ...event, event: 'run', pipeline: 'build', result: 'failed' })).toBe('a failed run of build')
  })
  it('has a problem until one is chosen', () => {
    expect(startProblem(event)).not.toBeNull()
    expect(startProblem({ ...event, event: 'commit' })).toBeNull()
    expect(startProblem({ ...event, event: 'push' as never })).toContain('push')
  })
})
