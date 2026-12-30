import { describe, expect, it } from 'vitest'
import { emptyDesign, emptySheet, type CircuitDesign, type PlacedPart, type Sheet } from '../design'
import { busMembers, circuitItem, findNets, netPins } from '../nets'

/** One pin at the position of the part. */
const DOT = { name: 'Point', version: 1, value: { prefix: 'P', pins: [{ number: '1', name: '', kind: 'passive' as const }], symbol: { pins: [{ pin: '1', at: [0, 0] as [number, number], towards: 'up' as const, length: 0 }], shapes: [] } } }
const SUPPLY = { name: 'Ground', version: 1, value: { ...DOT.value, prefix: undefined, value: 'GND', supply: 'everywhere' as const, pins: [{ number: '1', name: '', kind: 'power-in' as const }] } }

function design(main: Partial<Sheet>, others: Record<string, Partial<Sheet>> = {}): CircuitDesign {
  const sheets = Object.fromEntries(Object.entries({ main, ...others }).map(([id, sheet]) => [id, { ...emptySheet(id), ...sheet }]))
  return { ...emptyDesign('Test'), library: { part: { point: DOT, ground: SUPPLY } }, sheets }
}
const point = (ref: string, x: number, y: number): PlacedPart => ({ id: ref, part: 'point', ref, at: [x, y] })
const ground = (id: string, x: number, y: number, value?: string): PlacedPart => ({ id, part: 'ground', at: [x, y], ...(value != null ? { value } : {}) })
const connected = (d: CircuitDesign): string[] => findNets(d).map((net) => netPins(net, d).map((p) => p.ref).join(' ')).filter((refs) => refs !== '').sort()

// Each of these was tried in KiCad 10, which gave the same answer
describe('what is connected on a sheet', () => {
  it('is a wire with the pins at its ends', () => expect(connected(design({ parts: [point('A', 0, 0), point('B', 10, 0)], wires: [[[0, 0], [10, 0]]] }))).toEqual(['A B']))
  it('is not a pin or a wire that touches the middle of a wire', () =>
    expect(connected(design({ parts: [point('A', 0, 0), point('B', 10, 0), point('C', 5, 0), point('D', 7, 5)], wires: [[[0, 0], [10, 0]], [[7, 0], [7, 5]]] }))).toEqual(['A B', 'C', 'D']))
  it('is a crossing with a dot, and not one without', () => {
    const cross = { parts: [point('A', 0, 0), point('B', 5, 5)], wires: [[[0, 0], [10, 0]], [[5, -5], [5, 5]]] as Sheet['wires'] }
    expect(connected(design(cross))).toEqual(['A', 'B'])
    expect(connected(design({ ...cross, dots: [[5, 0]] }))).toEqual(['A B'])
  })
  it('is everything with one name, wherever the label is on its wire', () => {
    const parts = [point('A', 0, 0), point('B', 20, 0), point('C', 40, 0), point('D', 60, 0), ground('g', 60, 0)]
    const names = ['sheet', 'everywhere', 'block'] as const
    expect(connected(design({ parts, wires: [[[0, 0], [10, 0]]], labels: names.map((reach, i) => ({ reach, name: 'GND', at: [[5, 0], [20, 0], [40, 0]][i] as [number, number] })) }))).toEqual(['A B C D'])
  })
  it('depends on capital letters', () => expect(connected(design({ parts: [point('A', 0, 0), point('B', 9, 0)], labels: [{ reach: 'sheet', name: 'Clk', at: [0, 0] }, { reach: 'sheet', name: 'CLK', at: [9, 0] }] }))).toEqual(['A', 'B']))
  it('is not lost to the small errors of adding fractions', () => expect(connected(design({ parts: [point('A', 0.1 + 0.2, 0), point('B', 9, 0)], wires: [[[0.3, 0], [9, 0]]] }))).toEqual(['A B']))
})

describe('several sheets', () => {
  const inner = { parts: [point('X', 0, 0), point('Y', 50, 0)], labels: [{ reach: 'block' as const, name: 'IN', at: [0, 0] as [number, number] }, { reach: 'sheet' as const, name: 'GND2', at: [50, 0] as [number, number] }] }
  const block = (id: string, x: number): Sheet['blocks'][number] => ({ id, sheet: 'inner', name: id, at: [x, 0], size: [10, 10], pins: [{ name: 'IN', at: [x, 5] }] })

  it('connects a pin of a block with the label inside, for each block by itself', () => {
    const d = design(
      { parts: [point('A', 100, 5), point('B', 200, 5)], blocks: [block('one', 100), block('two', 200)] },
      { inner: { ...inner, parts: inner.parts.map((p) => ({ ...p, uses: { one: { ref: `${p.ref}1` }, two: { ref: `${p.ref}2` } } })) } }
    )
    expect(connected(d)).toEqual(['A X1', 'B X2', 'Y1', 'Y2'])
    expect(circuitItem(d).nets.map((n) => n.name)).toEqual(['/one/GND2', '/one/IN', '/two/GND2', '/two/IN'])
    expect(circuitItem(d).parts.map((p) => p.ref)).toEqual(['A', 'B', 'X1', 'X2', 'Y1', 'Y2'])
  })

  it('connects supplies and the labels for everywhere, and no others', () => {
    const d = design(
      { parts: [point('A', 0, 0), ground('g', 0, 0), point('B', 9, 0), point('C', 20, 0)], labels: [{ reach: 'everywhere', name: 'RESET', at: [9, 0] }, { reach: 'sheet', name: 'GND2', at: [20, 0] }], blocks: [block('one', 100)] },
      { inner: { ...inner, parts: [...inner.parts, point('Z', 70, 0), point('W', 80, 0), ground('h', 80, 0)], labels: [...inner.labels, { reach: 'everywhere', name: 'RESET', at: [70, 0] }] } }
    )
    expect(connected(d)).toEqual(['A W', 'B Z', 'C', 'X', 'Y'])
  })
})

describe('buses', () => {
  const names = (name: string, groups = {}): string[] | undefined => busMembers(name, groups)?.map((m) => m.name)
  it('have a list of names in one name', () => {
    expect(names('D[0..3]')).toEqual(['D0', 'D1', 'D2', 'D3'])
    expect(names('D[3..0]_IN')).toEqual(['D0_IN', 'D1_IN', 'D2_IN', 'D3_IN'])
    expect(names('USB{DP, DM ~{EN}}')).toEqual(['USB.DP', 'USB.DM', 'USB.~{EN}'])
    expect(names('{A[0..1] SPI}', { SPI: ['CLK', 'DATA'] })).toEqual(['A0', 'A1', 'CLK', 'DATA'])
    expect(names('I2C_{CAM}{I2C}', { I2C: ['SCL', 'SDA'] })).toEqual(['I2C_{CAM}.SCL', 'I2C_{CAM}.SDA'])
  })
  it('are told from the name of one wire', () => {
    for (const name of ['CLK', '~{RESET}', 'SPI.~{CS}', 'V_{IN}', 'D0', 'A[0]', '']) expect(names(name), name).toBeUndefined()
  })
  it('end when a group contains itself', () => expect(names('{A}', { A: ['A', 'B'] })?.every((n) => n === 'A' || n === 'B')).toBe(true))
})

it('turns the unit of a part with the sheet it is on', () => {
  const value = { prefix: 'U', pins: ['1', '2'].map((number) => ({ number, name: '', kind: 'passive' as const })), symbol: { pins: [1, 2].map((unit) => ({ pin: String(unit), at: [0, 0] as [number, number], towards: 'up' as const, length: 0, unit })), shapes: [] } }
  const block = (id: string): Sheet['blocks'][number] => ({ id, sheet: 'inner', name: id, at: [0, 0], size: [9, 9], pins: [] })
  const d = design({ blocks: [block('a'), block('b')] }, { inner: { parts: [{ id: 'u', part: 'double', at: [0, 0], uses: { a: { ref: 'U1' }, b: { ref: 'U1', unit: 2 } } }], labels: [{ reach: 'sheet', name: 'OUT', at: [0, 0] }] } })
  d.library.part['double'] = { name: 'Double', version: 1, value }
  expect(circuitItem(d)).toMatchObject({ parts: [{ ref: 'U1' }], nets: [{ name: '/a/OUT', pins: [{ ref: 'U1', pin: '1' }] }, { name: '/b/OUT', pins: [{ ref: 'U1', pin: '2' }] }] })
})
