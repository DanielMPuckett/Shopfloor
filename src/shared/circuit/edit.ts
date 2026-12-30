import type { PartValue } from '../item-types'
import type { KeptEntry } from '../library/kinds'
import { followLabels } from './blocks'
import { contains, MAIN, pinsOf, refAt, sheetUses, unitAt, withSheet, type Block, type CircuitDesign, type KeptPart, type NetLabel, type PlacedPart, type Sheet } from './design'
import { boxOf, boxOfMarks, drawLabel, drawNote, drawPart, plainText, type Box } from './draw'
import { isOn } from './nets'
import { freeId, idsOn, labelsFor, labelUses, letters, nextRef, refsOf } from './refs'
import { GRID, STEPS_PER_MM, tidy, turned, type Placement, type Point, type SymbolPin } from './symbol'

// ---------------------------------------------------------------------------
// Changes to a drawing. Each gives a new design and leaves the old one as it
// was, which is what undo goes back to. The screen and agents use the same ones.
// ---------------------------------------------------------------------------

const LISTS = ['parts', 'blocks', 'wires', 'dots', 'unused', 'labels', 'buses', 'taps', 'notes', 'drawings'] as const
type List = (typeof LISTS)[number]
/** One thing on a sheet, by its place in its list: `wires 3`. Parts and blocks go by their id: `parts 4f2a`. */
export type Thing = `${List} ${string}`

const nameOf = (list: List, item: unknown, index: number): Thing => `${list} ${list === 'parts' || list === 'blocks' ? (item as { id: string }).id : index}`
const listOf = (thing: Thing): List => thing.slice(0, thing.indexOf(' ')) as List
export const keyOf = (thing: Thing): string => thing.slice(thing.indexOf(' ') + 1)

export const everything = (sheet: Sheet): Thing[] => LISTS.flatMap((list) => sheet[list].map((item, i) => nameOf(list, item, i)))
/** Those of the things that are still there. */
export const stillThere = (sheet: Sheet, things: readonly Thing[]): Thing[] => {
  const all = new Set(everything(sheet))
  return things.filter((thing) => all.has(thing))
}

export const onGrid = ([x, y]: Point): Point => [tidy(Math.round(x / GRID) * GRID), tidy(Math.round(y / GRID) * GRID)]
const plus = ([x, y]: Point, [dx, dy]: Point): Point => [tidy(x + dx), tidy(y + dy)]
const same = (a: Point, b: Point): boolean => a[0] === b[0] && a[1] === b[1]
const placeKey = ([x, y]: Point): string => `${Math.round(x * STEPS_PER_MM)} ${Math.round(y * STEPS_PER_MM)}`

const valueOf = (design: CircuitDesign, part: PlacedPart): PartValue => design.library.part[part.part].value


// ---------------------------------------------------------------------------
// Dots: where three or more ends meet
// ---------------------------------------------------------------------------

/** Every end on a sheet that a wire can connect to. */
export function endsOn(sheet: Sheet, design: Pick<CircuitDesign, 'library'>): Point[] {
  return [
    ...sheet.parts.flatMap((part) => pinsOf(part, design.library.part[part.part].value).map((p) => p.at)),
    ...sheet.blocks.flatMap((block) => block.pins.map((pin) => pin.at)),
    ...sheet.wires.flatMap((line) => [line[0], line[line.length - 1]]),
    ...sheet.taps.flat()
  ]
}

/**
 * Connects what was put on something else, as people expect: an end on the middle of a wire gets a dot.
 * Only looks at `near`, so that nothing changes where the person did not work, and leaves out the wires
 * in `except`, which found their own way.
 */
function connect(sheet: Sheet, design: CircuitDesign, near: readonly Point[], except: readonly Point[][] = []): Sheet {
  const ends = new Map<string, number>()
  for (const end of endsOn(sheet, design)) ends.set(placeKey(end), (ends.get(placeKey(end)) ?? 0) + 1)
  // At a corner, two pieces of one wire meet
  for (const line of sheet.wires) for (const p of line.slice(1, -1)) ends.set(placeKey(p), (ends.get(placeKey(p)) ?? 0) + 2)
  const dots = new Map(sheet.dots.map((dot) => [placeKey(dot), dot]))
  for (const place of new Map(near.map((p) => [placeKey(p), p])).values()) {
    const key = placeKey(place)
    const here = ends.get(key) ?? 0
    const through = sheet.wires.filter((line) => !except.includes(line) && isOn(place, line) && !line.some((p) => same(p, place))).length
    if ((through > 0 && here > 0) || here > 2) dots.set(key, place)
    else if (through < 2 && here < 3 && !except.some((line) => isOn(place, line)) && !sheet.buses.some((line) => isOn(place, line))) dots.delete(key)
  }
  return { ...sheet, dots: [...dots.values()] }
}

/** The ends that these wires pass over. */
const passedBy = (sheet: Sheet, design: CircuitDesign, lines: ReadonlyArray<readonly Point[]>): Point[] => (lines.length === 0 ? [] : endsOn(sheet, design).filter((end) => lines.some((line) => isOn(end, line))))

/** Without corners that aren't one, and without steps of no length. */
export function straightened(line: readonly Point[]): Point[] {
  const result: Point[] = []
  for (const p of line) {
    const [before, last] = [result[result.length - 2], result[result.length - 1]]
    if (last != null && same(p, last)) continue
    const isStraight = before != null && ((before[0] === last[0] && last[0] === p[0]) || (before[1] === last[1] && last[1] === p[1]))
    if (isStraight) result[result.length - 1] = p
    else result.push(p)
  }
  return result
}

// ---------------------------------------------------------------------------
// Adding things
// ---------------------------------------------------------------------------

export interface Placed {
  design: CircuitDesign
  /** What was added, to select it. */
  things: Thing[]
}

/** Puts a part on a sheet, with the next free label. The design keeps a copy of the part. */
export function placePart(design: CircuitDesign, sheetId: string, entry: KeptEntry, placement: Placement & Pick<PlacedPart, 'unit' | 'ref'>): Placed {
  const value = entry.value as PartValue
  // A design that has it keeps its own version, until the person updates it
  const kept: KeptPart = design.library.part[entry.id] ?? { name: entry.name, version: entry.version, value }
  const next = { ...design, library: { ...design.library, part: { ...design.library.part, [entry.id]: kept } } }
  const sheet = next.sheets[sheetId]
  const id = freeId(idsOn(sheet))
  const labels = kept.value.supply != null ? {} : placement.ref != null ? { ref: placement.ref } : labelsFor(next, sheetId, kept.value.prefix ?? 'U', refsOf(next))
  const part: PlacedPart = { id, part: entry.id, ...labels, ...placement }
  const added = withSheet(next, sheetId, (s) => ({ ...s, parts: [...s.parts, part] }))
  return { design: withSheet(added, sheetId, (s) => connect(s, added, pinsOf(part, kept.value).map((p) => p.at))), things: [`parts ${id}`] }
}

const TAP = 2 * GRID

/** The short slanted wire from a wire's end on a bus, and the wire without that piece. Nothing when there is no room for it. */
function tapped(sheet: Sheet, line: Point[]): { line: Point[]; tap: [Point, Point] } | null {
  const [end, next] = line
  const bus = sheet.buses.find((b) => isOn(end, b))
  if (bus == null || next == null || Math.hypot(next[0] - end[0], next[1] - end[1]) < TAP) return null
  const [ux, uy] = [Math.sign(next[0] - end[0]), Math.sign(next[1] - end[1])]
  const from: Point = [tidy(end[0] + ux * TAP), tidy(end[1] + uy * TAP)]
  const to = ([-1, 1] as const).map((side): Point => [tidy(end[0] + Math.abs(uy) * side * TAP), tidy(end[1] + Math.abs(ux) * side * TAP)]).find((p) => isOn(p, bus))
  return to != null ? { line: [from, ...line.slice(1)], tap: [to, from] } : null
}

export function addWire(design: CircuitDesign, sheetId: string, corners: readonly Point[]): Placed {
  let line = straightened(corners)
  if (line.length < 2) return { design, things: [] }
  // A wire leaves a bus at a slant, which is how people see that it is one of many
  const taps: Array<[Point, Point]> = []
  for (let i = 0; i < 2; i++) {
    const found = tapped(design.sheets[sheetId], line)
    if (found != null) taps.push(found.tap)
    line = straightened([...(found?.line ?? line)].reverse())
  }
  if (line.length < 2) return { design, things: [] }
  const added = withSheet(design, sheetId, (s) => ({ ...s, taps: [...s.taps, ...taps], wires: [...s.wires, line], unused: s.unused.filter((p) => !same(p, line[0]) && !same(p, line[line.length - 1])) }))
  const sheet = added.sheets[sheetId]
  return { design: withSheet(added, sheetId, (s) => connect(s, added, [line[0], line[line.length - 1], ...passedBy(sheet, added, [line])])), things: [`wires ${sheet.wires.length - 1}`] }
}

/** The two ways to go around one corner, along the grid. */
export const around = (from: Point, to: Point, firstUp = false): Point[] => straightened([from, firstUp ? [from[0], to[1]] : [to[0], from[1]], to])

/** Puts something at a place, or takes it away when it is already there. */
export function toggle(design: CircuitDesign, sheetId: string, list: 'dots' | 'unused', at: Point): CircuitDesign {
  return withSheet(design, sheetId, (s) => ({ ...s, [list]: s[list].some((p) => same(p, at)) ? s[list].filter((p) => !same(p, at)) : [...s[list], at] }))
}

const DIRECTIONS: Record<Turn, Point> = { 0: [1, 0], 90: [0, -1], 180: [-1, 0], 270: [0, 1] }

/** Which way a label at a place points: away from the wire or the pin that it is on. */
export function labelTurn(sheet: Sheet, design: CircuitDesign, sheetId: string, at: Point): NetLabel['turn'] {
  const facing = ([dx, dy]: Point): NetLabel['turn'] => turnOf(Number(Object.entries(DIRECTIONS).find(([, [x, y]]) => x === Math.sign(dx) && y === Math.sign(dy))?.[0] ?? 0))
  for (const wire of sheet.wires) {
    for (const [end, next] of [wire.slice(0, 2), wire.slice(-2).reverse()]) if (same(end, at)) return facing([end[0] - next[0], end[1] - next[1]])
  }
  const pin = sheetPins(design, sheetId).find((p) => same(p.at, at))
  return pin != null ? facing(pin.outward) : undefined
}

/** Puts a name on a wire or a pin. One that leads to the block of this sheet gives that block a pin. */
export function addLabel(design: CircuitDesign, sheetId: string, label: NetLabel): Placed {
  const before = design.sheets[sheetId]
  const next = withSheet(design, sheetId, (s) => ({ ...s, labels: [...s.labels, label], unused: s.unused.filter((p) => !same(p, label.at)) }))
  return { design: followLabels(before, next, sheetId), things: [`labels ${before.labels.length}`] }
}

export function changeLabel(design: CircuitDesign, sheetId: string, index: number, patch: Partial<NetLabel>): CircuitDesign {
  const before = design.sheets[sheetId]
  const next = withSheet(design, sheetId, (s) => ({
    ...s,
    labels: s.labels.map((label, i) => (i === index ? (Object.fromEntries(Object.entries({ ...label, ...patch }).filter(([, v]) => v !== undefined)) as NetLabel) : label))
  }))
  return followLabels(before, next, sheetId, patch.name != null ? { from: before.labels[index].name, to: patch.name } : undefined)
}

export function addBus(design: CircuitDesign, sheetId: string, corners: readonly Point[]): Placed {
  const line = straightened(corners)
  if (line.length < 2) return { design, things: [] }
  return { design: withSheet(design, sheetId, (s) => ({ ...s, buses: [...s.buses, line] })), things: [`buses ${design.sheets[sheetId].buses.length}`] }
}

export const addNote = (design: CircuitDesign, sheetId: string, text: string, at: Point): Placed => ({
  design: withSheet(design, sheetId, (s) => ({ ...s, notes: [...s.notes, { text, at, align: 'left' }] })),
  things: [`notes ${design.sheets[sheetId].notes.length}`]
})

export const changeNote = (design: CircuitDesign, sheetId: string, index: number, text: string): CircuitDesign =>
  withSheet(design, sheetId, (s) => ({ ...s, notes: s.notes.map((note, i) => (i === index ? { ...note, text } : note)) }))

/** Gives a design the part as it is in the library now, everywhere it is used. */
export const updatePart = (design: CircuitDesign, { id, name, version, value }: KeptEntry): CircuitDesign => ({
  ...design,
  library: { ...design.library, part: { ...design.library.part, [id]: { name, version, value: value as PartValue } } }
})

/** Uses another part in the place of this one, everywhere in the design. */
export function replacePart(design: CircuitDesign, from: string, entry: KeptEntry): CircuitDesign {
  const { [from]: _, ...part } = design.library.part
  const sheets = Object.fromEntries(Object.entries(design.sheets).map(([id, s]) => [id, s.parts.some((p) => p.part === from) ? { ...s, parts: s.parts.map((p) => (p.part === from ? { ...p, part: entry.id } : p)) } : s]))
  return updatePart({ ...design, sheets, library: { ...design.library, part } }, entry)
}

export const changePart = (design: CircuitDesign, sheetId: string, id: string, patch: Partial<PlacedPart>): CircuitDesign =>
  withSheet(design, sheetId, (s) => ({
    ...s,
    parts: s.parts.map((p) => (p.id === id ? (Object.fromEntries(Object.entries({ ...p, ...patch }).filter(([, v]) => v !== undefined)) as PlacedPart) : p))
  }))

// ---------------------------------------------------------------------------
// Moving, turning and mirroring
// ---------------------------------------------------------------------------

/** How places and directions change. */
interface Motion {
  at: (p: Point) => Point
  part: (p: PlacedPart) => Pick<PlacedPart, 'turn' | 'mirror'>
  /** Only moved: texts keep their place beside their part. */
  isMove: boolean
}

type Turn = 0 | 90 | 180 | 270
const turnOf = (n: number): PlacedPart['turn'] => {
  const turn = (((n % 360) + 360) % 360) as Turn
  return turn === 0 ? undefined : turn
}

/** Applies a motion to some things. Wires that end on them come along. */
function change(design: CircuitDesign, sheetId: string, things: readonly Thing[], motion: Motion, blocksNow?: Block[]): CircuitDesign {
  const chosen = new Set(things)
  const before = design.sheets[sheetId]
  const has = (list: List, item: unknown, i: number): boolean => chosen.has(nameOf(list, item, i))
  const each = <T>(list: List, items: T[], next: (item: T) => T): T[] => items.map((item, i) => (has(list, item, i) ? next(item) : item))
  const line = <T extends Point[]>(points: T): T => points.map(motion.at) as T
  const directed = <T extends { at: Point; turn?: PlacedPart['turn'] }>(item: T): T => {
    if (motion.isMove) return { ...item, at: motion.at(item.at) }
    // Where its text goes to, found by moving the place next to it
    const [from, to] = [motion.at(item.at), motion.at(plus(item.at, DIRECTIONS[item.turn ?? 0]))]
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
    const { turn: _old, ...rest } = item
    const turn = turnOf(dx > 0 ? 0 : dx < 0 ? 180 : dy < 0 ? 90 : 270)
    return { ...rest, at: from, ...(turn != null ? { turn } : {}) } as T
  }

  const parts = each('parts', before.parts, (part) => {
    const { turn: _turn, mirror: _mirror, texts, ...rest } = part
    const moved: PlacedPart = { ...rest, at: motion.at(part.at), ...motion.part(part) }
    // After a turn, the texts go where they fit
    if (texts != null && motion.isMove) moved.texts = Object.fromEntries(Object.entries(texts).map(([key, text]) => [key, { ...text, at: motion.at(text.at) }]))
    else if (texts?.ref?.hide === true || texts?.value?.hide === true) moved.texts = Object.fromEntries(Object.entries(texts).filter(([, text]) => text.hide).map(([key, text]) => [key, { at: motion.at(text.at), hide: true as const }]))
    return moved
  })
  const blocks = blocksNow ?? each('blocks', before.blocks, (block) => {
    const [a, b] = [motion.at(block.at), motion.at(plus(block.at, block.size))]
    const [left, top]: Point = [Math.min(a[0], b[0]), Math.min(a[1], b[1])]
    const size: Point = [tidy(Math.abs(a[0] - b[0])), tidy(Math.abs(a[1] - b[1]))]
    return { ...block, at: [left, top] as Point, size, pins: block.pins.map((pin) => ({ ...pin, at: motion.at(pin.at) })) }
  })

  // Where each end went that a wire can hold on to
  const went = new Map<string, Point>()
  const stays = new Set<string>()
  before.parts.forEach((part, i) => {
    const value = valueOf(design, part)
    const now = pinsOf(parts[i], value)
    pinsOf(part, value).forEach(({ at }, n) => (parts[i] === part ? stays.add(placeKey(at)) : went.set(placeKey(at), now[n].at)))
  })
  before.blocks.forEach((block, i) => block.pins.forEach((pin, n) => (blocks[i] === block ? stays.add(placeKey(pin.at)) : went.set(placeKey(pin.at), blocks[i].pins[n].at))))
  for (const list of ['wires', 'buses'] as const) {
    before[list].forEach((wire, i) => {
      for (const end of [wire[0], wire[wire.length - 1]]) if (has(list, wire, i) && !went.has(placeKey(end))) went.set(placeKey(end), motion.at(end))
    })
  }

  const touched: Point[] = [...went.values()]
  const bridges: Array<[Point, Point]> = []
  for (const [key, to] of went) {
    // Two pins that touched stay connected when one of them goes
    const [x, y] = key.split(' ').map((n) => Number(n) / STEPS_PER_MM)
    if (stays.has(key) && !same([x, y], to)) bridges.push([[x, y], to])
    touched.push([x, y])
  }
  const held = [...endsOn(before, design), ...before.buses.flatMap((bus) => [bus[0], bus[bus.length - 1]]), ...before.dots, ...before.labels.map((l) => l.at)]
  const avoid: Avoid = {
    pins: endsOn({ ...before, parts, blocks, wires: [], taps: [] }, design),
    corners: new Set(before.wires.filter((wire, i) => !has('wires', wire, i) && !went.has(placeKey(wire[0])) && !went.has(placeKey(wire[wire.length - 1]))).flat().map(placeKey))
  }
  avoid.bodies = bodiesOn({ parts }, design)
  /** The next wires go around this one's corners. */
  const settled = (wire: Point[]): Point[] => {
    for (const p of wire) avoid.corners.add(placeKey(p))
    return wire
  }
  const wires = before.wires.map((wire, i) => (has('wires', wire, i) ? line(wire) : settled(straightened(pulled(wire, went, held, avoid)))))
  const bridged = bridges.map(([from, to]) => settled(route(from, to, false, avoid)))
  const { at } = motion
  const after: Sheet = {
    ...before,
    parts,
    blocks,
    wires: [...wires.filter((w) => w.length > 1), ...bridged],
    dots: before.dots.map((dot, i) => (has('dots', dot, i) ? at(dot) : (went.get(placeKey(dot)) ?? dot))),
    unused: before.unused.map((p, i) => (has('unused', p, i) ? at(p) : (went.get(placeKey(p)) ?? p))),
    labels: before.labels.map((label, i) => {
      if (has('labels', label, i)) return directed(label)
      const to = went.get(placeKey(label.at))
      return to != null ? { ...label, at: to } : label
    }),
    buses: before.buses.map((bus, i) => (has('buses', bus, i) ? line(bus) : straightened(pulled(bus, went, held, { pins: [], corners: new Set() })))),
    taps: each('taps', before.taps, line),
    notes: each('notes', before.notes, (note) => ({ ...note, at: at(note.at) })),
    drawings: each('drawings', before.drawings, (shape) => {
      switch (shape.kind) {
        case 'line': return { ...shape, points: line(shape.points) }
        case 'curve': return { ...shape, points: line(shape.points) }
        case 'box': return { ...shape, from: at(shape.from), to: at(shape.to) }
        case 'arc': return { ...shape, from: at(shape.from), through: at(shape.through), to: at(shape.to) }
        default: return { ...shape, at: at(shape.at) }
      }
    })
  }
  const next = withSheet(design, sheetId, () => after)
  const moved = wires.filter((_, i) => has('wires', before.wires[i], i))
  const found = [...wires.filter((w, i) => w !== before.wires[i] && !moved.includes(w)), ...bridged]
  return withSheet(next, sheetId, (s) => connect(s, next, [...touched, ...passedBy(s, next, moved)], found))
}

export interface Avoid {
  /** Pins, which a wire must not pass: it would look as if it were connected there. */
  pins: readonly Point[]
  /** Corners of other wires, by place. Two wires with a corner on one place are connected. */
  corners: Set<string>
  /** Bodies of parts, which a wire goes around when there is a way. */
  bodies?: readonly Box[]
}

const bodies = new WeakMap<PlacedPart, Box>()
const bodiesOn = (sheet: Pick<Sheet, 'parts'>, design: Pick<CircuitDesign, 'library'>): Box[] =>
  sheet.parts.flatMap((part) => {
    const { value } = design.library.part[part.part]
    if (value.supply != null) return []
    const known = bodies.get(part) ?? drawPart(value, part, part.unit).body
    bodies.set(part, known)
    return [known]
  })
/** Whether a line along the grid goes through a box, and not only along its edge. */
const crosses = (line: readonly Point[], { left, top, right, bottom }: Box): boolean =>
  line.slice(1).some(([bx, by], i) => {
    const [ax, ay] = line[i]
    return Math.max(ax, bx) > left && Math.min(ax, bx) < right && Math.max(ay, by) > top && Math.min(ay, by) < bottom
  })

const isClear = (line: Point[], { pins, corners }: Avoid): boolean => {
  const [from, to] = [line[0], line[line.length - 1]]
  return !pins.some((p) => !same(p, from) && !same(p, to) && isOn(p, line)) && !line.slice(1, -1).some((p) => corners.has(placeKey(p)))
}

/** What a new wire has to go around. */
export const avoidOn = (sheet: Sheet, design: Pick<CircuitDesign, 'library'>): Avoid => ({ pins: endsOn({ ...sheet, wires: [], taps: [] }, design), corners: new Set(sheet.wires.flatMap((wire) => wire.slice(1, -1)).map(placeKey)), bodies: bodiesOn(sheet, design) })

/** A way along the grid from one place to another that passes none of `avoid`, if there is a short one. */
export function route(from: Point, to: Point, firstUp: boolean, avoid: Avoid): Point[] {
  const ways = [around(from, to, firstUp), around(from, to, !firstUp)]
  // Around it: a few steps to one side, from the start or from the end
  for (const far of [2, 3, 4, 6].map((n) => n * GRID)) {
    for (const by of [far, -far]) {
      for (const [x, y] of [from, to]) {
        const [aside, level] = [tidy(x + by), tidy(y + by)]
        const [flat, upright] = [straightened([from, [from[0], level], [to[0], level], to]), straightened([from, [aside, from[1]], [aside, to[1]], to])]
        ways.push(...(firstUp ? [flat, upright] : [upright, flat]))
      }
    }
  }
  const clear = ways.filter((line) => isClear(line, avoid))
  return clear.find((line) => !avoid.bodies?.some((body) => crosses(line, body))) ?? clear[0] ?? ways[0]
}

/** A wire whose ends moved, with its parts still straight. `held` are places where something else may be connected to it. */
function pulled(wire: Point[], went: Map<string, Point>, held: readonly Point[], avoid: Avoid): Point[] {
  const [start, end] = [went.get(placeKey(wire[0])), went.get(placeKey(wire[wire.length - 1]))]
  if (start == null && end == null) return wire
  const pull = (line: Point[], to: Point): Point[] => {
    const [from, next, ...rest] = line
    if (same(from, to)) return line
    const isFlat = from[1] === next[1]
    // It only gets longer when something is connected along the way
    if (held.some((p) => !same(p, from) && isOn(p, [from, next]) && (rest.length > 0 || !same(p, next)))) return [...route(to, from, false, avoid), ...line.slice(1)]
    // The next corner gives way, unless it is the other end
    if (rest.length > 0 && (isFlat || from[0] === next[0])) {
      const short: Point[] = [to, isFlat ? [next[0], to[1]] : [to[0], next[1]], ...rest]
      if (isClear(short.slice(0, 3), avoid)) return short
    }
    return [...route(to, next, isFlat, avoid), ...rest]
  }
  let line = wire
  if (start != null) line = pull(line, start)
  if (end != null) line = pull([...line].reverse(), end).reverse()
  return line
}

const STILL: Motion = { at: (p) => p, part: (p) => p, isMove: true }
/** Gives blocks other pins or another size. Wires on their pins come along. The pins keep their order. */
export const withBlocks = (design: CircuitDesign, sheetId: string, blocks: Block[]): CircuitDesign => change(design, sheetId, [], STILL, blocks)

export function move(design: CircuitDesign, sheetId: string, things: readonly Thing[], by: Point): CircuitDesign {
  if (by[0] === 0 && by[1] === 0) return design
  return change(design, sheetId, things, { at: (p) => plus(p, by), part: ({ turn, mirror }) => ({ ...(turn != null ? { turn } : {}), ...(mirror != null ? { mirror } : {}) }), isMove: true })
}

/** The place around which things turn: the part itself, or the middle of all of them. */
function pivot(design: CircuitDesign, sheetId: string, things: readonly Thing[]): Point | null {
  const sheet = design.sheets[sheetId]
  if (things.length === 1 && listOf(things[0]) === 'parts') return sheet.parts.find((p) => p.id === keyOf(things[0]))?.at ?? null
  const box = boxOf(things.flatMap((thing) => corners(boxOfThing(design, sheetId, thing))))
  return box != null ? onGrid([(box.left + box.right) / 2, (box.top + box.bottom) / 2]) : null
}

type Facing = Pick<Placement, 'turn' | 'mirror'>

export function turnedLeft({ turn, mirror }: Facing): Facing {
  // What is mirrored turns the other way inside
  const next = turnOf((turn ?? 0) + (mirror != null ? -90 : 90))
  return { ...(next != null ? { turn: next } : {}), ...(mirror != null ? { mirror } : {}) }
}

export function mirrored({ turn, mirror: now }: Facing, axis: 'x' | 'y'): Facing {
  if (now == null) return { ...(turn != null ? { turn } : {}), mirror: axis }
  // Twice the same is nothing, and both together is half a turn
  const next = now === axis ? turn : turnOf((turn ?? 0) + 180)
  return next != null ? { turn: next } : {}
}

/** A quarter turn against the clock. */
export function turnLeft(design: CircuitDesign, sheetId: string, things: readonly Thing[]): CircuitDesign {
  const centre = pivot(design, sheetId, things)
  if (centre == null) return design
  const [cx, cy] = centre
  return change(design, sheetId, things, {
    at: ([x, y]) => [tidy(cx + (y - cy)), tidy(cy - (x - cx))],
    part: turnedLeft,
    isMove: false
  })
}

/** Turned over: `y` swaps left and right, `x` swaps top and bottom. */
export function mirror(design: CircuitDesign, sheetId: string, things: readonly Thing[], axis: 'x' | 'y'): CircuitDesign {
  const centre = pivot(design, sheetId, things)
  if (centre == null) return design
  const [cx, cy] = centre
  return change(design, sheetId, things, {
    at: ([x, y]) => (axis === 'y' ? [tidy(2 * cx - x), y] : [x, tidy(2 * cy - y)]),
    part: (part) => mirrored(part, axis),
    isMove: false
  })
}

// ---------------------------------------------------------------------------
// Deleting and copying
// ---------------------------------------------------------------------------

/** Takes things away, and the copies of parts that nothing uses any more. */
export function remove(design: CircuitDesign, sheetId: string, things: readonly Thing[]): CircuitDesign {
  if (things.length === 0) return design
  const chosen = new Set(things)
  const before = design.sheets[sheetId]
  const left = <T>(list: List): T[] => (before[list] as T[]).filter((item, i) => !chosen.has(nameOf(list, item, i)))
  const after = { ...before, ...Object.fromEntries(LISTS.map((list) => [list, left(list)])) }
  const ends = [...before.wires, ...before.taps].filter((w) => !after.wires.includes(w)).flat()
  const pins = before.parts.filter((p) => !after.parts.includes(p)).flatMap((p) => pinsOf(p, valueOf(design, p)).map((pin) => pin.at))
  // A mark on a pin that is gone would mean nothing
  after.unused = after.unused.filter((p) => !pins.some((pin) => same(pin, p)))
  const next = labelUses(tidyUp(followLabels(before, withSheet(design, sheetId, () => after), sheetId)))
  return withSheet(next, sheetId, (s) => connect(s, next, [...ends, ...pins].filter((p) => after.dots.some((dot) => same(dot, p)))))
}

/** Leaves out the copies of parts, and the sheets, that nothing uses. */
function tidyUp(design: CircuitDesign): CircuitDesign {
  const shown = new Set(sheetUses(design).map((use) => use.sheet))
  const sheets = Object.fromEntries(Object.entries(design.sheets).filter(([id]) => id === MAIN || shown.has(id)))
  const used = new Set(Object.values(sheets).flatMap((sheet) => sheet.parts.map((p) => p.part)))
  return { ...design, sheets, library: { ...design.library, part: Object.fromEntries(Object.entries(design.library.part).filter(([id]) => used.has(id))) } }
}

/** What was copied, with all it needs to go into another design. */
export interface Clip {
  sheet: Sheet
  library: CircuitDesign['library']
  sheets: CircuitDesign['sheets']
}

export function copy(design: CircuitDesign, sheetId: string, things: readonly Thing[]): Clip {
  const chosen = new Set(things)
  const from = design.sheets[sheetId]
  const sheet = { ...from, ...Object.fromEntries(LISTS.map((list) => [list, (from[list] as unknown[]).filter((item, i) => chosen.has(nameOf(list, item, i)))])) }
  // A part on a repeated sheet takes along the label of its first use
  sheet.parts = sheet.parts.map(({ uses, ...part }) => ({ ...part, ...(uses != null ? { ref: Object.values(uses)[0]?.ref ?? part.ref } : {}) }))
  return { sheet, library: design.library, sheets: design.sheets }
}

/** Adds a copy, moved by `by`, with free labels. */
export function paste(design: CircuitDesign, sheetId: string, clip: Clip, by: Point): Placed {
  const sheet = design.sheets[sheetId]
  const [ids, refs] = [idsOn(sheet), refsOf(design)]
  const renamed = new Map<string, Pick<PlacedPart, 'ref' | 'uses'>>()
  const parts = clip.sheet.parts.map((part): PlacedPart => {
    // The units of one part stay together
    const labels = part.ref == null ? {} : (renamed.get(part.ref) ?? labelsFor(design, sheetId, letters(part.ref) || 'U', refs))
    if (part.ref != null) renamed.set(part.ref, labels)
    const { ref: _ref, ...rest } = part
    return { ...rest, ...labels, id: freeId(ids) }
  })
  const library = { ...design.library.part }
  for (const { part } of parts) library[part] ??= clip.library.part[part]
  // A block keeps the sheet that it shows. One that this design doesn't have comes along.
  const sheets = { ...design.sheets }
  const blocks = clip.sheet.blocks.flatMap((b): Block[] => {
    if (sheets[b.sheet]?.name !== clip.sheets[b.sheet].name) bring(clip, b.sheet, sheets, library, refs)
    return b.sheet === sheetId || contains(sheets, b.sheet, sheetId) ? [] : [{ ...b, id: freeId(ids) }]
  })
  const next = { ...design, sheets, library: { ...design.library, part: library } }
  // Moved before it is added, or it would hold on to what it was copied from
  const alone = withSheet(next, sheetId, () => ({ ...clip.sheet, parts, blocks }))
  const added = move(alone, sheetId, everything(alone.sheets[sheetId]), by).sheets[sheetId]
  const things: Thing[] = LISTS.flatMap((list) => added[list].map((item, i) => nameOf(list, item, sheet[list].length + i)))
  const merged = withSheet(next, sheetId, () => ({ ...sheet, ...Object.fromEntries(LISTS.map((list) => [list, [...sheet[list], ...added[list]]])) }))
  const joined = withSheet(merged, sheetId, (s) => connect(s, merged, [...endsOn(added, next), ...passedBy(s, merged, added.wires)]))
  return { design: labelUses(followLabels(sheet, joined, sheetId)), things }
}

/** Takes a sheet of another design along, with all that it shows. One of the same id and another name is not touched. */
function bring(from: Clip, sheetId: string, sheets: CircuitDesign['sheets'], library: CircuitDesign['library']['part'], refs: Set<string>): void {
  if (sheets[sheetId] != null) return
  // Its parts get free labels here. The units of one part stay together.
  const renamed = new Map<string, string>()
  const parts = from.sheets[sheetId].parts.map(({ uses, ...part }): PlacedPart => {
    library[part.part] ??= from.library.part[part.part]
    const old = part.ref ?? Object.values(uses ?? {})[0]?.ref
    if (old == null) return part
    const ref = renamed.get(old) ?? nextRef(letters(old) || 'U', refs)
    renamed.set(old, ref)
    return { ...part, ref }
  })
  sheets[sheetId] = { ...from.sheets[sheetId], parts }
  for (const b of from.sheets[sheetId].blocks) bring(from, b.sheet, sheets, library, refs)
}

// ---------------------------------------------------------------------------
// Finding things
// ---------------------------------------------------------------------------

const corners = (box: Box | null): Point[] => (box == null ? [] : [[box.left, box.top], [box.right, box.bottom]])

export function boxOfThing(design: CircuitDesign, sheetId: string, thing: Thing, path = ''): Box | null {
  const sheet = design.sheets[sheetId]
  const [list, key] = [listOf(thing), keyOf(thing)]
  if (list === 'parts') {
    const part = sheet.parts.find((p) => p.id === key)
    return part != null ? drawPart(valueOf(design, part), part, unitAt(part, path)).box : null
  }
  if (list === 'blocks') {
    const block = sheet.blocks.find((b) => b.id === key)
    return block != null ? { left: block.at[0], top: block.at[1], right: block.at[0] + block.size[0], bottom: block.at[1] + block.size[1] } : null
  }
  const i = Number(key)
  if (list === 'labels') return sheet.labels[i] != null ? boxOfMarks(drawLabel(sheet.labels[i])) : null
  if (list === 'notes') return sheet.notes[i] != null ? boxOfMarks(drawNote(sheet.notes[i])) : null
  if (list === 'dots' || list === 'unused') return sheet[list][i] != null ? boxOf([sheet[list][i]]) : null
  if (list === 'drawings') {
    const shape = sheet.drawings[i]
    if (shape == null) return null
    if (shape.kind === 'line' || shape.kind === 'curve') return boxOf(shape.points)
    if (shape.kind === 'box') return boxOf([shape.from, shape.to])
    if (shape.kind === 'arc') return boxOf([shape.from, shape.through, shape.to])
    return boxOf([shape.at])
  }
  return sheet[list][i] != null ? boxOf(sheet[list][i]) : null
}

const distance = ([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number => {
  const [dx, dy] = [bx - ax, by - ay]
  const t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - ax - t * dx, py - ay - t * dy)
}
const farFrom = (p: Point, line: readonly Point[]): number => Math.min(...line.slice(1).map((b, i) => distance(p, line[i], b)))

export interface SheetPin {
  /** The part or block it is on. */
  thing: Thing
  /** What people call it: `R1 pin 2` or `U1 pin 3, Out`. */
  label: string
  at: Point
  /** Where a wire leaves it to. */
  outward: Point
}

const INWARD: Record<SymbolPin['towards'], Point> = { right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1] }
export function outwardOf({ towards }: Pick<SymbolPin, 'towards'>, facing: Facing): Point {
  const [x, y] = turned(INWARD[towards], facing)
  return [-x + 0, -y + 0]
}

/** Every pin on a sheet that a wire can go to, part by part. */
export function sheetPins({ library, sheets }: CircuitDesign, sheetId: string, path = ''): SheetPin[] {
  const sheet = sheets[sheetId]
  return [
    ...sheet.parts.flatMap((part) => {
      const { name: partName, value } = library.part[part.part]
      const label = refAt(part, path) ?? part.value ?? value.value ?? partName
      return pinsOf(part, value, unitAt(part, path)).map(({ pin, drawn, at }): SheetPin => ({
        thing: `parts ${part.id}`,
        label: value.supply != null ? label : `${label} pin ${pin.number}${pin.name !== '' ? `, ${plainText(pin.name)}` : ''}`,
        at,
        outward: outwardOf(drawn, part)
      }))
    }),
    ...sheet.blocks.flatMap((b) => b.pins.map((pin): SheetPin => ({ thing: `blocks ${b.id}`, label: `${b.name} pin ${pin.name}`, at: pin.at, outward: pin.at[0] <= b.at[0] ? [-1, 0] : pin.at[0] >= tidy(b.at[0] + b.size[0]) ? [1, 0] : pin.at[1] <= b.at[1] ? [0, -1] : [0, 1] })))
  ]
}

/** What people call a thing. */
export function labelOfThing({ library, sheets }: CircuitDesign, sheetId: string, thing: Thing, path = ''): string {
  const sheet = sheets[sheetId]
  const [list, key] = [listOf(thing), keyOf(thing)]
  if (list === 'parts') {
    const part = sheet.parts.find((p) => p.id === key)
    if (part == null) return ''
    const kept = library.part[part.part]
    return [refAt(part, path), kept.name, part.value ?? kept.value.value].filter((text) => text != null && text !== '').join(', ')
  }
  if (list === 'blocks') return `Block ${sheet.blocks.find((b) => b.id === key)?.name ?? ''}`
  const i = Number(key)
  if (list === 'labels') return `Label ${plainText(sheet.labels[i].name)}`
  if (list === 'notes') return `Note: ${sheet.notes[i].text}`
  return { wires: 'Wire', dots: 'Connection', unused: 'Left open', buses: 'Bus', taps: 'Bus wire', drawings: 'Drawing' }[list]
}

/** What a click at a place means: the smallest thing there, and a wire only when nothing else is. */
export function thingAt(design: CircuitDesign, sheetId: string, at: Point, reach: number, path = ''): Thing | null {
  const sheet = design.sheets[sheetId]
  const near = (box: Box | null): box is Box => box != null && at[0] >= box.left - reach && at[0] <= box.right + reach && at[1] >= box.top - reach && at[1] <= box.bottom + reach
  const size = (box: Box): number => (box.right - box.left) * (box.bottom - box.top)
  const boxes = (['parts', 'labels', 'notes', 'unused', 'blocks'] as const).flatMap((list) =>
    sheet[list].flatMap((item, i) => {
      const thing = nameOf(list, item, i)
      const box = boxOfThing(design, sheetId, thing, path)
      return near(box) ? [{ thing, size: size(box) }] : []
    })
  )
  const [smallest] = boxes.sort((a, b) => a.size - b.size)
  if (smallest != null) return smallest.thing
  for (const list of ['wires', 'buses', 'taps'] as const) {
    const [best] = sheet[list].map((line, i) => ({ i, far: farFrom(at, line) })).filter(({ far }) => far <= reach).sort((a, b) => a.far - b.far)
    if (best != null) return `${list} ${best.i}`
  }
  const shape = sheet.drawings.findIndex((d) => {
    if (d.kind === 'line' || d.kind === 'curve') return farFrom(at, d.points) <= reach
    if (d.kind === 'box') return farFrom(at, [d.from, [d.to[0], d.from[1]], d.to, [d.from[0], d.to[1]], d.from]) <= reach
    return d.kind === 'arc' ? farFrom(at, [d.from, d.through, d.to]) <= reach : Math.abs(Math.hypot(at[0] - d.at[0], at[1] - d.at[1]) - (d.kind === 'circle' ? d.radius : 0)) <= reach
  })
  return shape >= 0 ? `drawings ${shape}` : null
}

/** What lies wholly inside a box. */
export function thingsIn(design: CircuitDesign, sheetId: string, area: Box, path = ''): Thing[] {
  return everything(design.sheets[sheetId]).filter((thing) => {
    const box = boxOfThing(design, sheetId, thing, path)
    return box != null && box.left >= area.left && box.right <= area.right && box.top >= area.top && box.bottom <= area.bottom
  })
}
