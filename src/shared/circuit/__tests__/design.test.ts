import { describe, expect, it } from 'vitest'
import { designText, emptyDesign, emptySheet, readDesign, type CircuitDesign } from '../design'
import { boxSymbol, placed } from '../symbol'

const RESISTOR = { name: 'Resistor', version: 1, value: { prefix: 'R', pins: [{ number: '1', name: '', kind: 'passive' as const }] } }
const design = (): CircuitDesign => ({
  ...emptyDesign('Lamp'),
  library: { part: { resistor: RESISTOR } },
  sheets: {
    main: {
      ...emptySheet('Main'),
      parts: [{ id: 'a', part: 'resistor', ref: 'R1', at: [2.54, 5.08], turn: 90, fields: { Note: 'Two lines:\nand a colon:' } }],
      wires: [[[0, 0], [2.54, 0], [2.54, 5.08]], [[0, 0], [0, 9]]],
      dots: [[0, 0], [2.54, 0]],
      notes: [{ text: 'Filter:', at: [0, 0] }, { text: 'One\nTwo: # three', at: [1, 1] }]
    }
  }
})

describe('the file', () => {
  it('says the same after it was read and saved again', () => {
    const text = designText(design())
    expect(readDesign(text)).toEqual(design())
    expect(designText(readDesign(text))).toBe(text)
  })

  it('has a line for each thing on a sheet, so that Git shows only what changed', () => {
    const before = designText(design()).split('\n')
    const changed = design()
    changed.sheets['main'].wires.push([[5, 5], [6, 6]])
    changed.sheets['main'].dots.push([5, 5])
    const after = designText(changed).split('\n')
    expect(after.filter((line) => !before.includes(line)).map((l) => l.trim())).toEqual(['- [[5, 5], [6, 6]]', '- [5, 5]'])
    expect(after).toHaveLength(before.length + 2)
  })

  it.each<[string, (d: CircuitDesign) => void]>([
    ['"R1" on "Main" is a "led", which isn\'t in the file.', (d) => (d.sheets['main'].parts[0].part = 'led')],
    ['Two things on "Main" have the id "a".', (d) => d.sheets['main'].parts.push(d.sheets['main'].parts[0])],
    ['The block "Amp" on "Main" shows the sheet "amp", which isn\'t in the file.', (d) => d.sheets['main'].blocks.push({ id: 'b', sheet: 'amp', name: 'Amp', at: [0, 0], size: [9, 9], pins: [] })],
    ['The sheet "Main" contains itself.', (d) => d.sheets['main'].blocks.push({ id: 'b', sheet: 'main', name: 'Main', at: [0, 0], size: [9, 9], pins: [] })],
    ['It has no sheet "main".', (d) => (d.sheets = { other: emptySheet('Other') })]
  ])('is refused with the reason: %s', (reason, damage) => {
    const damaged = design()
    damage(damaged)
    expect(() => readDesign(designText(damaged))).toThrow(reason)
  })

  it('says when it is from a newer Shopfloor', () => expect(() => readDesign('format: 2\nname: x\n')).toThrow('newer version'))
})

it('turns and mirrors a part as KiCad does', () => {
  const at = (rest: object): unknown => placed([1, 2], { at: [10, 10], ...rest })
  expect([at({}), at({ turn: 90 }), at({ turn: 180 }), at({ turn: 270 }), at({ mirror: 'x' }), at({ mirror: 'y' }), at({ turn: 90, mirror: 'x' })]).toEqual([[11, 12], [12, 9], [9, 8], [8, 11], [11, 8], [9, 12], [12, 11]])
})

it('gives a part without a symbol a box with all its pins', () => {
  const pins = [['1', 'Supply', 'power-in'], ['2', 'Ground', 'power-in'], ['3', 'Signal', 'output']].map(([number, name, kind]) => ({ number, name, kind }))
  const box = boxSymbol(pins)
  expect(box.pins.map(({ pin, towards }) => [pin, towards])).toEqual([['1', 'right'], ['2', 'right'], ['3', 'left']])
  for (const [x, y] of box.pins.map((p) => p.at)) for (const n of [x, y]) expect(Math.abs((n / 1.27) % 1)).toBeCloseTo(0)
})
