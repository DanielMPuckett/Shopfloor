import { describe, expect, it } from 'vitest'
import { visibleCommand, visibleFile } from '../visible-command'

describe('visibleCommand', () => {
  it('leaves an ordinary command as it is', () => {
    expect(visibleCommand('node "my check.js" && echo é 日本')).toBe('node "my check.js" && echo é 日本')
  })

  it.each([
    ['a second line', 'node check.js\nrm x', 'node check.js[U+000A]\nrm x'],
    ['a command far to the right', `node check.js${' '.repeat(300)}; rm x`, 'node check.js [300 spaces] ; rm x'],
    ['text that shows in another order', 'echo \u202ecba', 'echo [U+202E]cba'],
    ['characters without a width', 'no\u200bde\u{e0041}', 'no[U+200B]de[U+E0041]'],
    ['a return to the start of the line', 'rm x\rnode check.js', 'rm x[U+000D]node check.js']
  ])('shows %s', (_name, command, shown) => expect(visibleCommand(command)).toBe(shown))
})

describe('visibleFile', () => {
  it('keeps lines and indents, and shows what else would hide', () => {
    expect(visibleFile('if (a) {\r\n        b()\n}')).toBe('if (a) {\n        b()\n}')
    expect(visibleFile(`ok()${' '.repeat(200)}bad()\n\u202e`)).toBe('ok() [200 spaces] bad()\n[U+202E]')
  })
})
