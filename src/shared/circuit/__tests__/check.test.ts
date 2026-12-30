import { describe, expect, it } from 'vitest'
import { keep } from '../../library/kinds'
import { BUILT_IN_PARTS } from '../../library/parts'
import type { PIN_KINDS } from '../../item-types'
import { checkWiring } from '../check'
import { designText, emptyDesign, readDesign, type CircuitDesign } from '../design'
import { addLabel, addWire, placePart, toggle } from '../edit'
import { addBlock } from '../edit-blocks'
import { clashOf } from '../rules'
import type { Point } from '../symbol'

const g = (x: number, y: number): Point => [Math.round(x * 12700) / 10000, Math.round(y * 12700) / 10000]
const entry = (id: string): ReturnType<typeof keep> => {
  const found = BUILT_IN_PARTS.find((p) => p.id === id)
  if (found == null) throw new Error(id)
  return keep({ ...found, kind: 'part', place: 'built-in' })
}
/** A part with one pin, which is where the part is. */
const pinOf = (kind: (typeof PIN_KINDS)[number]): ReturnType<typeof keep> => ({
  kind: 'part', id: kind, version: 1, name: kind,
  value: { prefix: 'U', pins: [{ number: '1', name: 'P', kind }], symbol: { pins: [{ pin: '1', at: [0, 0], towards: 'right', length: 2.54 }], shapes: [] } }
})
const put = (d: CircuitDesign, part: ReturnType<typeof keep>, at: Point): CircuitDesign => placePart(d, 'main', part, { at }).design
const rules = (d: CircuitDesign): string[] => checkWiring(d).map((p) => p.rule).sort()

/** Two pins with a wire between them. */
const pair = (a: (typeof PIN_KINDS)[number], b: (typeof PIN_KINDS)[number]): CircuitDesign => addWire(put(put(emptyDesign('Test'), pinOf(a), g(10, 10)), pinOf(b), g(20, 10)), 'main', [g(10, 10), g(20, 10)]).design

describe('the wiring check', () => {
  it('says which pin has no connection, and takes a mark for an answer', () => {
    const d = put(emptyDesign('Test'), pinOf('output'), g(10, 10))
    expect(checkWiring(d)).toEqual([{ rule: 'open-pin', severity: 'error', path: '', at: [g(10, 10)], text: "Pin 1 (P) of U1 isn't connected to anything. Connect it, or mark it as unused." }])
    expect(rules(toggle(d, 'main', 'unused', g(10, 10)))).toEqual([])
  })

  it('finds outputs that clash, inputs without a signal and missing power', () => {
    expect(checkWiring(pair('output', 'output'))).toEqual([
      { rule: 'clash', severity: 'error', path: '', at: [g(10, 10), g(20, 10)], text: 'Pin 1 (P) of U1 is an output, and pin 1 (P) of U2 is an output too. Connected like this, they work against each other, which can damage them.' }
    ])
    expect(rules(pair('output', 'input'))).toEqual([])
    expect(rules(pair('input', 'input'))).toEqual(['no-signal'])
    expect(rules(pair('power-in', 'passive'))).toEqual(['no-power'])
    expect(rules(pair('power-in', 'power-out'))).toEqual([])
  })

  it('says it once for each pin when many clash', () => {
    let d = emptyDesign('Test')
    for (let i = 0; i < 40; i++) d = addLabel(put(d, pinOf('output'), g(10, 10 + 4 * i)), 'main', { reach: 'sheet', name: 'BUSY', at: g(10, 10 + 4 * i) }).design
    expect(rules(d)).toHaveLength(39)
  })

  it('finds a missing supply on another sheet', () => {
    // A supply symbol asks for power. The mark for a connector gives it.
    const lone = put(addWire(put(put(emptyDesign('Test'), entry('ground'), g(10, 10)), pinOf('passive'), g(20, 10)), 'main', [g(10, 10), g(20, 10)]).design, pinOf('power-in'), g(40, 10))
    const { rule, at } = checkWiring(lone)[0]
    expect({ rule, at }).toEqual({ rule: 'no-power', at: [g(10, 10)] })
  })

  it('finds a block that does not match its sheet', () => {
    let d = addBlock(emptyDesign('Test'), 'main', { name: 'left' }, g(20, 20)).design
    const inside = Object.keys(d.sheets)[1]
    d = addLabel(placePart(d, inside, pinOf('passive'), { at: g(40, 40) }).design, inside, { reach: 'block', name: 'IN', at: g(40, 40) }).design
    d.sheets['main'].blocks[0].pins = []
    expect(rules(d)).toContain('block-pins')
  })

  it('goes by the rules that a schematic sets for itself', () => {
    const d = pair('output', 'output')
    expect(checkWiring({ ...d, check: { clash: 'warning' } })[0].severity).toBe('warning')
    expect(rules({ ...d, check: { clash: 'off' } })).toEqual([])
    expect(readDesign(designText({ ...d, check: { clash: 'off' } })).check).toEqual({ clash: 'off' })
  })

  it('knows pairs of pins in both orders', () => {
    expect([clashOf('output', 'power-out'), clashOf('power-out', 'output')]).toEqual(['error', 'error'])
    expect([clashOf('tri-state', 'bidirectional'), clashOf('unspecified', 'input'), clashOf('unspecified', 'free')]).toEqual([null, 'warning', null])
  })
})
