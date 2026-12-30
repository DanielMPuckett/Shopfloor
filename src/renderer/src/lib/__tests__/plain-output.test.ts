import { expect, it } from 'vitest'
import { plainOutput } from '../plain-output'

it('shows what a terminal would show in the end', () => {
  expect(plainOutput('\x1b[32mok\x1b[0m \x1b]0;title\x07done')).toBe('ok done')
  expect(plainOutput('10%\r50%\r100%\r\nnext\r\n')).toBe('100%\nnext\n')
  // Still on the way
  expect(plainOutput('10%\r50%\r')).toContain('50%')
})
