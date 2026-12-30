import { describe, expect, it } from 'vitest'
import { keep } from '../../library/kinds'
import { BUILT_IN_PARTS } from '../../library/parts'
import { designText, emptyDesign, readDesign, type CircuitDesign } from '../design'
import { addBus, addLabel, addWire, changeLabel, copy, move, paste, placePart, remove, sheetPins } from '../edit'
import { addBlock, moveBlockPin, resizeBlock, sheetsToShow } from '../edit-blocks'
import { circuitItem } from '../nets'
import type { Point } from '../symbol'

const entry = (id: string): ReturnType<typeof keep> => {
  const found = BUILT_IN_PARTS.find((p) => p.id === id)
  if (found == null) throw new Error(id)
  return keep({ ...found, kind: 'part', place: 'built-in' })
}
const g = (x: number, y: number): Point => [Math.round(x * 12700) / 10000, Math.round(y * 12700) / 10000]
/** Each connection of two pins or more. */
const nets = (d: CircuitDesign): string[] => circuitItem(d).nets.filter((n) => n.pins.length > 1).map((n) => n.pins.map((p) => `${p.ref}.${p.pin}`).join(' ')).sort()
const at = (d: CircuitDesign, sheet: string, label: string): Point => {
  const pin = sheetPins(d, sheet).find((p) => p.label === label)
  if (pin == null) throw new Error(`no ${label} among ${sheetPins(d, sheet).map((p) => p.label).join('; ')}`)
  return pin.at
}

/** A sheet with a resistor between IN and OUT, shown twice on the main sheet as `left` and `right`. */
function twice(): CircuitDesign {
  let d = addBlock(emptyDesign('Test'), 'main', { name: 'left' }, g(20, 20)).design
  const inside = Object.keys(d.sheets)[1]
  d = placePart(d, inside, entry('resistor'), { at: g(40, 40) }).design
  d = addLabel(d, inside, { reach: 'block', name: 'IN', signal: 'input', at: g(40, 37) }).design
  d = addLabel(d, inside, { reach: 'block', name: 'OUT', signal: 'output', at: g(40, 43) }).design
  return addBlock(d, 'main', { name: 'right', sheet: inside }, g(60, 20)).design
}

describe('a block', () => {
  it('stands for real parts of its own each time it is used', () => {
    const d = twice()
    expect(d.sheets['left'].parts[0].uses).toEqual({ [d.sheets['main'].blocks[0].id]: { ref: 'R1' }, [d.sheets['main'].blocks[1].id]: { ref: 'R2' } })
    const joined = addWire(d, 'main', [at(d, 'main', 'left pin OUT'), at(d, 'main', 'right pin IN')]).design
    expect(nets(joined)).toEqual(['R1.2 R2.1'])
    expect(readDesign(designText(joined))).toEqual(joined)
  })

  it('changes everywhere when its sheet is changed', () => {
    const d = placePart(twice(), 'left', entry('capacitor'), { at: g(40, 46) }).design
    expect(nets(d)).toEqual(['C1.1 R1.2', 'C2.1 R2.2'])
  })

  it('gets a pin for each label that leads to it, and keeps its wires when one gets another name', () => {
    let d = twice()
    d = addWire(d, 'main', [at(d, 'main', 'left pin OUT'), at(d, 'main', 'right pin IN')]).design
    d = changeLabel(d, 'left', 1, { name: 'SIGNAL' })
    expect(d.sheets['main'].blocks[1].pins.map((p) => p.name)).toEqual(['IN', 'SIGNAL'])
    expect(nets(d)).toEqual(['R1.2 R2.1'])
    d = remove(d, 'left', ['labels 0'])
    expect(d.sheets['main'].blocks.map((b) => b.pins.map((p) => p.name))).toEqual([['SIGNAL'], ['SIGNAL']])
  })

  it('keeps its wires when its pins or its size change', () => {
    let d = twice()
    d = addWire(d, 'main', [at(d, 'main', 'left pin OUT'), at(d, 'main', 'right pin IN')]).design
    const [{ id }] = d.sheets['main'].blocks
    expect(nets(resizeBlock(d, 'main', id, g(26, 12)))).toEqual(['R1.2 R2.1'])
    expect(nets(moveBlockPin(d, 'main', id, 'OUT', 'down'))).toEqual(['R1.2 R2.1'])
    expect(nets(moveBlockPin(d, 'main', id, 'OUT', 'left'))).toEqual(['R1.2 R2.1'])
    expect(nets(move(d, 'main', [`blocks ${id}`], g(-3, 5)))).toEqual(['R1.2 R2.1'])
  })

  it('goes with its labels when it is deleted', () => {
    const d = twice()
    const one = remove(d, 'main', [`blocks ${d.sheets['main'].blocks[0].id}`])
    expect(one.sheets['left'].parts[0]).toMatchObject({ ref: 'R2' })
    expect(one.sheets['left'].parts[0].uses).toBeUndefined()
    expect(Object.keys(remove(one, 'main', [`blocks ${one.sheets['main'].blocks[0].id}`]).sheets)).toEqual(['main'])
  })

  it('never shows the sheet that it is on', () => {
    const d = addBlock(twice(), 'left', { name: 'deep' }, g(80, 80)).design
    expect(sheetsToShow(d, 'main')).toEqual(['left', 'deep'])
    expect(sheetsToShow(d, 'deep')).toEqual([])
    const clip = copy(d, 'main', [`blocks ${d.sheets['main'].blocks[0].id}`])
    expect(paste(d, 'deep', clip, g(5, 5)).design.sheets['deep'].blocks).toEqual([])
  })

  it('can be copied, also into another schematic', () => {
    const d = twice()
    const clip = copy(d, 'main', [`blocks ${d.sheets['main'].blocks[0].id}`])
    expect(circuitItem(paste(d, 'main', clip, g(0, 40)).design).parts.map((p) => p.ref)).toEqual(['R1', 'R2', 'R3'])
    const mine = placePart(emptyDesign('Other'), 'main', entry('resistor'), { at: g(5, 5) }).design
    const other = paste(mine, 'main', clip, g(0, 0)).design
    expect(circuitItem(other).parts.map((p) => p.ref)).toEqual(['R1', 'R2'])
    expect(readDesign(designText(other))).toEqual(other)
  })
})

describe('labels', () => {
  it('connect across sheets when they reach everywhere, and only there', () => {
    let d = addBlock(emptyDesign('Test'), 'main', { name: 'other' }, g(80, 80)).design
    for (const sheet of ['main', 'other']) {
      d = placePart(d, sheet, entry('resistor'), { at: g(20, 20) }).design
      d = addLabel(d, sheet, { reach: 'everywhere', name: 'CLOCK', at: g(20, 17) }).design
      d = addLabel(d, sheet, { reach: 'sheet', name: 'LOCAL', at: g(20, 23) }).design
    }
    expect(nets(d)).toEqual(['R1.1 R2.1'])
  })
})

describe('a bus', () => {
  it('takes wires in at a slant, which their labels tell apart', () => {
    let d = placePart(emptyDesign('Test'), 'main', entry('connector-4'), { at: g(40, 20) }).design
    d = placePart(d, 'main', entry('connector-4'), { at: g(40, 60) }).design
    d = addBus(d, 'main', [g(20, 0), g(20, 80)]).design
    d = addLabel(d, 'main', { reach: 'sheet', name: 'D[0..3]', at: g(20, 0) }).design
    for (const [ref, bit, pin] of [['J1', 0, 1], ['J1', 1, 2], ['J2', 0, 3], ['J2', 1, 1]] as const) {
      const [x, y] = at(d, 'main', `${ref} pin ${pin}`)
      d = addWire(d, 'main', [[x, y], [g(20, 0)[0], y]]).design
      d = addLabel(d, 'main', { reach: 'sheet', name: `D${bit}`, at: [x, y] }).design
    }
    expect(d.sheets['main'].taps).toHaveLength(4)
    expect(nets(d)).toEqual(['J1.1 J2.3', 'J1.2 J2.1'])
  })
})
