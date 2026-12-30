import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { designText, readDesign } from '../../design'
import { circuitItem } from '../../nets'
import { readKicad, type ReadFile } from '../read'
import { all, one, readSx, word, type Sx } from '../sexpr'

const folder = join(__dirname, 'sensor-node')
const read: ReadFile = (path) => (existsSync(join(folder, path)) ? readFileSync(join(folder, path), 'utf8') : null)
const listed = (file: Sx[], list: string, item: string): Sx[][] => all(one(file, list) ?? [], item)
const edited = (change: (text: string) => string): ReadFile => (path) => {
  const text = read(path)
  return text != null && path === 'sensor-node.kicad_sch' ? change(text) : text
}

describe('a KiCad project with two uses of one sheet, buses, supplies and a chip with three units', () => {
  const { design, leftOut } = readKicad('sensor-node.kicad_sch', read)
  const item = circuitItem(design)
  // Made by `kicad-cli sch export netlist` of KiCad 10
  const theirs = readSx(readFileSync(join(folder, 'sensor-node.net'), 'utf8'))

  it('has the same parts', () => {
    const parts = listed(theirs, 'components', 'comp').map((c) => [word(c, 'ref'), word(c, 'value'), word(c, 'footprint') ?? ''])
    expect(item.parts.map((p) => [p.ref, p.value, p.footprint ?? '']).sort()).toEqual(parts.sort())
  })

  it('has the same connections, with the same names', () => {
    const nets = listed(theirs, 'nets', 'net').map((net) => ({ name: word(net, 'name') ?? '', pins: all(net, 'node').map((n) => `${word(n, 'ref')}.${word(n, 'pin')}`).sort() }))
    const ours = item.nets.map(({ name, pins }) => ({ name, pins: pins.map((p) => `${p.ref}.${p.pin}`).sort() }))
    const byPins = <T extends { pins: string[] }>(list: T[]): T[] => list.sort((a, b) => a.pins.join().localeCompare(b.pins.join()))
    expect(byPins(ours).map((n) => n.pins)).toEqual(byPins(nets).map((n) => n.pins))
    // KiCad makes up other names for wires that have none
    expect(ours.map((n) => n.name).filter((n) => !/^(Net|Open)-/.test(n)).sort()).toEqual(nets.map((n) => n.name).filter((n) => !/^(Net|unconnected)-/.test(n)).sort())
  })

  it('keeps the repeated sheet once, with a label for each use', () => {
    expect(Object.keys(design.sheets)).toEqual(['main', 'channel'])
    const [amplifier] = design.sheets['channel'].parts.filter((p) => p.uses != null && Object.values(p.uses).some((u) => u.unit != null))
    expect(Object.values(amplifier.uses ?? {})).toEqual([{ ref: 'U2' }, { ref: 'U2', unit: 2 }])
  })

  it('lists what it has no place for', () => expect(leftOut).toEqual([{ what: 'Net class labels', count: 1, sheets: ['Main'] }]))

  it('is the same file on every import', () => {
    const text = designText(design)
    expect(designText(readKicad('sensor-node.kicad_sch', read).design)).toBe(text)
    expect(designText(readDesign(text))).toBe(text)
  })
})

it('also lists what no version of KiCad had when this was written', () => {
  const { leftOut } = readKicad('sensor-node.kicad_sch', edited((text) => text.replace('(version 20', '(version 90').replace('(sheet_instances', '(new_thing "x") (new_thing "y") (sheet_instances')))
  expect(leftOut[0].what).toMatch(/newer KiCad/)
  expect(leftOut).toContainEqual({ what: '“new thing”', count: 2, sheets: ['Main'] })
})

it('fills in the variables of the project', () => {
  const files: ReadFile = (path) => (path.endsWith('.kicad_pro') ? '{"text_variables":{"MAKER":"Ada"}}' : edited((text) => text.replaceAll('Two channels', '${MAKER}: two channels'))(path))
  expect(readKicad('sensor-node.kicad_sch', files).design.sheets['main'].notes[0].text).toMatch(/^Ada: two channels/)
})

it.each<[string, string, ReadFile]>([
  ['KiCad 5 or older', 'old.sch', read],
  ['The sheet channel.kicad_sch is missing.', 'sensor-node.kicad_sch', (path) => (path.startsWith('channel') ? null : read(path))],
  ['contains itself', 'sensor-node.kicad_sch', edited((text) => text.replaceAll('channel.kicad_sch', 'sensor-node.kicad_sch'))],
  ['its end is missing', 'sensor-node.kicad_sch', edited((text) => text.trimEnd().slice(0, -1))],
  ['is not a KiCad schematic', 'sensor-node.kicad_sch', edited(() => '(kicad_pcb (version 1))')],
  ['This is not a KiCad file', 'sensor-node.kicad_sch', edited(() => 'hello')]
])('says what is wrong: %s', (reason, file, files) => expect(() => readKicad(file, files)).toThrow(reason))
