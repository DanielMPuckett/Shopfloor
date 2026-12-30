import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { keep } from '../../library/kinds'
import { BUILT_IN_PARTS } from '../../library/parts'
import { designText, emptyDesign, pinsOf, readDesign, type CircuitDesign } from '../design'
import { addWire, around, avoidOn, changePart, copy, everything, mirror, move, onGrid, paste, placePart, remove, replacePart, route, thingAt, thingsIn, toggle, turnLeft, type Thing } from '../edit'
import { readKicad } from '../kicad/read'
import { circuitItem } from '../nets'
import type { Point } from '../symbol'

const entry = (id: string): ReturnType<typeof keep> => {
  const found = BUILT_IN_PARTS.find((p) => p.id === id)
  if (found == null) throw new Error(id)
  return keep({ ...found, kind: 'part', place: 'built-in' })
}
/** Each connection as its pins, in order. */
const nets = (d: CircuitDesign): string[] => circuitItem(d).nets.map((n) => n.pins.map((p) => `${p.ref}.${p.pin}`).join(' ')).sort()
const pin = (d: CircuitDesign, thing: Thing, number: string): Point => {
  const part = d.sheets['main'].parts.find((p) => `parts ${p.id}` === thing)
  const found = part != null ? pinsOf(part, d.library.part[part.part].value).find((p) => p.pin.number === number) : undefined
  if (found == null) throw new Error(`${thing} has no pin ${number}`)
  return found.at
}

/** Two resistors with a wire from the second pin of the one to the first of the other. */
function pair(): { design: CircuitDesign; a: Thing; b: Thing; wire: Thing } {
  const one = placePart(emptyDesign('Test'), 'main', entry('resistor'), { at: onGrid([50, 50]) })
  const two = placePart(one.design, 'main', entry('resistor'), { at: onGrid([90, 70]) })
  const [a, b] = [one.things[0], two.things[0]]
  const wired = addWire(two.design, 'main', around(pin(two.design, a, '2'), pin(two.design, b, '1')))
  return { design: wired.design, a, b, wire: wired.things[0] }
}

it('places parts with the next free label, and wires them', () => {
  const { design } = pair()
  expect(design.sheets['main'].parts.map((p) => p.ref)).toEqual(['R1', 'R2'])
  expect(Object.keys(design.library.part)).toEqual(['resistor'])
  expect(nets(design)).toEqual(['R1.1', 'R1.2 R2.1', 'R2.2'])
  expect(designText(readDesign(designText(design)))).toBe(designText(design))
})

describe('wires stay connected', () => {
  it('when a part is moved, turned or mirrored', () => {
    const { design, a } = pair()
    const before = nets(design)
    expect(nets(move(design, 'main', [a], [12.7, -25.4]))).toEqual(before)
    expect(nets(turnLeft(design, 'main', [a]))).toEqual(before)
    expect(nets(mirror(design, 'main', [a], 'y'))).toEqual(before)
    for (const line of move(design, 'main', [a], [12.7, -25.4]).sheets['main'].wires) {
      for (const [i, p] of line.slice(1).entries()) expect(p[0] === line[i][0] || p[1] === line[i][1], 'is straight').toBe(true)
    }
  })

  it('between two pins that touched each other', () => {
    const one = placePart(emptyDesign('Test'), 'main', entry('resistor'), { at: [50.8, 50.8] })
    const end = pin(one.design, one.things[0], '2')
    const first = pinsOf({ id: 'x', part: 'resistor', at: [0, 0] }, one.design.library.part['resistor'].value)[0].at
    const two = placePart(one.design, 'main', entry('resistor'), { at: [end[0] - first[0], end[1] - first[1]] })
    expect(nets(two.design)).toContain('R1.2 R2.1')
    expect(nets(move(two.design, 'main', two.things, [25.4, 12.7]))).toEqual(nets(two.design))
  })

  it('in a whole project from KiCad, whichever thing is moved and turned', () => {
    const folder = join(__dirname, '../kicad/__tests__/sensor-node')
    const { design } = readKicad('sensor-node.kicad_sch', (path) => (existsSync(join(folder, path)) ? readFileSync(join(folder, path), 'utf8') : null))
    const before = nets(design)
    for (const sheet of ['main', 'channel']) {
      for (const thing of everything(design.sheets[sheet]).filter((t) => /^(parts|blocks)/.test(t))) {
        // Off the grid, so that it doesn't happen to touch anything else
        const away = move(design, sheet, [thing], [0.013, -0.017])
        expect(nets(away), `${sheet}: moved ${thing}`).toEqual(before)
        if (thing.startsWith('blocks')) continue
        const back = move(turnLeft(away, sheet, [thing]), sheet, [thing], [0.4, 0.3])
        expect(nets(back), `${sheet}: turned ${thing}`).toEqual(before)
      }
      expect(nets(move(design, sheet, everything(design.sheets[sheet]), [25.4, 25.4]))).toEqual(before)
      expect(nets(turnLeft(design, sheet, everything(design.sheets[sheet])))).toEqual(before)
      expect(nets(mirror(design, sheet, everything(design.sheets[sheet]), 'x'))).toEqual(before)
    }
  })
})

it('turns four times, and mirrors twice, to where it began', () => {
  const { design, a, b } = pair()
  const one = changePart(design, 'main', a.slice(6), { mirror: 'x' })
  // A part can be turned and mirrored in two ways that look the same
  const places = (d: CircuitDesign): unknown => d.sheets['main'].parts.map((p) => pinsOf(p, d.library.part[p.part].value).map(({ at }) => at))
  for (const things of [[a], [a, b]]) {
    expect(places([1, 2, 3, 4].reduce((d) => turnLeft(d, 'main', things), one))).toEqual(places(one))
    for (const axis of ['x', 'y'] as const) expect(places(mirror(mirror(one, 'main', things, axis), 'main', things, axis))).toEqual(places(one))
  }
})

describe('dots', () => {
  const isDot = (d: CircuitDesign, p: Point): boolean => d.sheets['main'].dots.some((dot) => dot[0] === p[0] && dot[1] === p[1])
  it('come where a wire ends on another, and go with it', () => {
    const { design, wire } = pair()
    const [start, corner] = design.sheets['main'].wires[Number(wire.slice(6))]
    const middle = onGrid([(start[0] + corner[0]) / 2, start[1]])
    const branch = addWire(design, 'main', [middle, [middle[0], middle[1] + 25.4]])
    expect(isDot(branch.design, middle)).toBe(true)
    expect(remove(branch.design, 'main', branch.things).sheets['main'].dots).toEqual([])
  })
  it('don’t come where wires only cross', () => {
    const { design, wire } = pair()
    const [start] = design.sheets['main'].wires[Number(wire.slice(6))]
    expect(addWire(design, 'main', [[start[0] + 5.08, start[1] - 10.16], [start[0] + 5.08, start[1] + 10.16]]).design.sheets['main'].dots).toEqual([])
  })
  it('come where a wire passes over a pin', () => {
    const one = placePart(emptyDesign('Test'), 'main', entry('resistor'), { at: [50.8, 50.8] })
    const end = pin(one.design, one.things[0], '1')
    const wired = addWire(one.design, 'main', [[end[0], end[1] - 10.16], [end[0], end[1] + 2.54]].map(([x, y], i): Point => (i === 0 ? [x - 5.08, end[1]] : [x + 5.08, y - 2.54])))
    expect(isDot(wired.design, end)).toBe(true)
  })
})

it('takes the mark of an open pin away when a wire comes', () => {
  const one = placePart(emptyDesign('Test'), 'main', entry('resistor'), { at: [50.8, 50.8] })
  const end = pin(one.design, one.things[0], '1')
  const marked = toggle(one.design, 'main', 'unused', end)
  expect(marked.sheets['main'].unused).toEqual([end])
  expect(toggle(marked, 'main', 'unused', end).sheets['main'].unused).toEqual([])
  expect(addWire(marked, 'main', [end, [end[0], end[1] - 12.7]]).design.sheets['main'].unused).toEqual([])
  expect(remove(marked, 'main', one.things).sheets['main'].unused).toEqual([])
})

it('copies with free labels, also into another design', () => {
  const { design } = pair()
  const clip = copy(design, 'main', everything(design.sheets['main']))
  const twice = paste(design, 'main', clip, [50.8, 0])
  expect(nets(twice.design)).toEqual(['R1.1', 'R1.2 R2.1', 'R2.2', 'R3.1', 'R3.2 R4.1', 'R4.2'])
  expect(twice.things).toHaveLength(3)
  expect(nets(paste(emptyDesign('Other'), 'main', clip, [0, 0]).design)).toEqual(['R1.1', 'R1.2 R2.1', 'R2.2'])
})

it('leaves nothing of a part that is deleted', () => {
  const { design } = pair()
  expect(remove(design, 'main', everything(design.sheets['main']))).toEqual(emptyDesign('Test'))
})

it('finds what is under a click and inside a box', () => {
  const { design, a, wire } = pair()
  const [start, next] = design.sheets['main'].wires[0]
  expect(thingAt(design, 'main', [50, 50], 1)).toBe(a)
  expect(thingAt(design, 'main', [(start[0] + next[0]) / 2, start[1] + 0.3], 1)).toBe(wire)
  expect(thingAt(design, 'main', [10, 10], 1)).toBeNull()
  expect(thingsIn(design, 'main', { left: 40, top: 40, right: 60, bottom: 60 })).toEqual([a])
  expect(thingsIn(design, 'main', { left: 0, top: 0, right: 200, bottom: 200 })).toHaveLength(3)
})

describe('a new wire', () => {
  it('goes around the body of a part', () => {
    const one = placePart(emptyDesign('Test'), 'main', entry('battery'), { at: [50.8, 50.8] })
    const minus = pin(one.design, one.things[0], '2')
    // The straight way from above would lead through the battery
    const line = route([76.2, 50.8], minus, false, avoidOn(one.design.sheets['main'], one.design))
    expect(line.at(-2)?.[1]).toBeGreaterThanOrEqual(minus[1])
  })
})

it('uses a part from the library in the place of one that only this design has', () => {
  const { design } = pair()
  const next = replacePart(design, 'resistor', { ...entry('resistor'), id: 'mine-1', name: 'My resistor' })
  expect(Object.entries(next.library.part).map(([id, p]) => [id, p.name])).toEqual([['mine-1', 'My resistor']])
  expect(nets(next)).toEqual(nets(design))
  expect(readDesign(designText(next)).sheets['main'].parts.map((p) => p.part)).toEqual(['mine-1', 'mine-1'])
})
