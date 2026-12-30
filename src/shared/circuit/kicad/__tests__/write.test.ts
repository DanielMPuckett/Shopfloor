import { expect, it } from 'vitest'
import { BUILT_IN_PARTS } from '../../../library/parts'
import { keep } from '../../../library/kinds'
import { emptyDesign, readDesign, type CircuitDesign, type PlacedPart } from '../../design'
import { addBlock } from '../../edit-blocks'
import { addLabel, addWire, around, onGrid, placePart } from '../../edit'
import { circuitItem } from '../../nets'
import { symbolOf, pinsOf } from '../../design'
import { readKicad } from '../read'
import { readSx } from '../sexpr'
import { writeKicad, writeNetlist } from '../write'

const entry = (id: string): ReturnType<typeof keep> => {
  const found = BUILT_IN_PARTS.find((p) => p.id === id)
  if (found == null) throw new Error(id)
  return keep({ ...found, kind: 'part', place: 'built-in' })
}
const nets = (d: CircuitDesign): string[] => circuitItem(d).nets.map((n) => n.pins.map((p) => `${p.ref}.${p.pin}`).join(' ')).sort()
const back = (d: CircuitDesign): CircuitDesign => {
  const { files, main } = writeKicad(d, 'test')
  return readKicad(main, (path) => files[path] ?? null).design
}

/** Two parts with a wire that has corners, and a sheet that is used twice. */
function twice(): CircuitDesign {
  let d = placePart(emptyDesign('Test'), 'main', entry('resistor'), { at: onGrid([50, 50]) }).design
  d = placePart(d, 'main', entry('led'), { at: onGrid([90, 80]) }).design
  const ends = d.sheets['main'].parts.map((p) => pinsOf(p, d.library.part[p.part].value)[0].at)
  d = addWire(d, 'main', around(ends[0], ends[1])).design
  for (const x of [130, 170]) d = addBlock(d, 'main', x === 130 ? { name: 'A/B' } : { name: 'Second', sheet: Object.keys(d.sheets)[1] }, onGrid([x, 50])).design
  const inner = Object.keys(d.sheets)[1]
  d = placePart(d, inner, entry('resistor'), { at: onGrid([50, 50]) }).design
  const [part] = d.sheets[inner].parts
  return addLabel(d, inner, { name: 'IN/1', reach: 'everywhere', at: pinsOf(part, d.library.part[part.part].value)[0].at, signal: 'input' }).design
}

it('keeps parts, labels and connections, also of a sheet that is used twice', () => {
  const design = twice()
  const again = back(design)
  expect(nets(again)).toEqual(nets(design))
  expect(circuitItem(again).parts.map((p) => [p.ref, p.value])).toEqual(circuitItem(design).parts.map((p) => [p.ref, p.value]))
  expect(Object.values(again.sheets).flatMap((s) => s.labels.map((l) => [l.name, l.reach, l.signal]))).toEqual([['IN/1', 'everywhere', 'input']])
  expect(again.sheets['main'].blocks.map((b) => b.name)).toEqual(['A/B', 'Second'])
  // The same design gives the same files
  expect(writeKicad(design, 'test')).toEqual(writeKicad(structuredClone(design), 'test'))
})

it('gives a part without a symbol the box that Shopfloor draws', () => {
  const value = { pins: [{ number: '1', name: 'A', kind: 'input' as const }, { number: '2', name: 'B', kind: 'output' as const }], value: 'Say "hi"\n' }
  const design = readDesign(JSON.stringify({ format: 1, name: 'Box', library: { part: { box: { name: 'My: part', version: 1, value } } }, sheets: { main: { name: 'Main', parts: [{ id: 'a', part: 'box', ref: 'U1', at: [50.8, 50.8] }] } } }))
  const [kept] = Object.values(back(design).library.part)
  expect(kept.name).toBe('My: part')
  expect(kept.value.value).toBe(value.value)
  expect(kept.value.symbol?.pins).toEqual(symbolOf(value).pins)
})

it('puts labels where they are in Shopfloor, however the part is turned', () => {
  const turns: Array<Pick<PlacedPart, 'turn' | 'mirror'>> = [{}, { turn: 90 }, { turn: 180 }, { turn: 270 }, { mirror: 'x' }, { mirror: 'y' }, { turn: 90, mirror: 'y' }]
  for (const placement of turns) {
    for (const own of [{ at: [40, 40] as [number, number], align: 'left' as const }, { at: [40, 40] as [number, number], turn: 90 as const, align: 'right' as const }, { at: [40, 40] as [number, number] }]) {
      let design = placePart(emptyDesign('Test'), 'main', entry('resistor'), { at: onGrid([50, 50]), ...placement }).design
      design = { ...design, sheets: { main: { ...design.sheets['main'], parts: design.sheets['main'].parts.map((p) => ({ ...p, texts: { ref: own } })) } } }
      expect(back(design).sheets['main'].parts[0].texts?.ref).toEqual(own)
    }
  }
})

it('writes a netlist', () => {
  const text = writeNetlist(twice(), 'test.circuit.yaml')
  expect(readSx(text)[0]).toBe('export')
  expect(text).toContain('(ref "D1")')
  expect(text).toMatch(/\(name "IN\/1"\)/)
})
