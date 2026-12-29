import { describe, expect, it } from 'vitest'
import { optionProblem, toolCall, toolCommand } from '../tools'

const call = (exec: string): ReturnType<typeof toolCall> => toolCall({ type: 'custom', name: 'x', exec })

describe('the command of a tool’s step', () => {
  it.each([
    [{}],
    [{ strict: true }],
    [{ file: 'boards/main.kicad_sch', strict: true }],
    [{ name: 'Main board, rev 2', limit: '-5', empty: '' }]
  ] as Array<[Record<string, string | true>]>)('gives the same settings back: %j', (options) => {
    expect(call(toolCommand('schematic-editor', 'check-wiring', options))).toEqual({ tool: 'schematic-editor', action: 'check-wiring', options })
  })

  it('reads settings written with a space', () => {
    expect(call('shopfloor tool a b --file x.txt --strict')?.options).toEqual({ file: 'x.txt', strict: true })
  })

  it.each(['shopfloor tool a b | tee log', 'shopfloor tool a b && rm x', 'shopfloor tool a', 'echo hi', 'shopfloor tool a b --name "$HOME"'])(
    'is not taken for a tool when it does more: %s',
    (exec) => expect(call(exec)).toBeNull()
  )

  it('refuses text that a shell would change', () => {
    expect(['ok (really) & fine', 'é'].map(optionProblem)).toEqual([null, null])
    for (const text of ['a"b', '$HOME', '`ls`', '%PATH%', 'a\\b', 'a\nb', 'wow!']) expect(optionProblem(text)).not.toBeNull()
  })
})
