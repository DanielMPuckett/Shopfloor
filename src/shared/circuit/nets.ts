import type { CircuitItem, PartValue } from '../item-types'
import { pinsOf, refAt, sheetUses, unitAt, type Block, type CircuitDesign, type NetLabel, type PlacedPart, type PlacedPin, type Sheet, type SheetUse } from './design'
import { STEPS_PER_MM, type Point } from './symbol'

// ---------------------------------------------------------------------------
// What is connected to what, worked out from the drawing. The rules are those
// of KiCad, so that a drawing means the same in both:
//  - wires connect where their ends meet, and elsewhere only where there is a dot
//  - a pin connects to the end of a wire or to another pin
//  - a label connects to any place of the wire it is on
//  - on one sheet, all labels and supply symbols of one name are connected
// ---------------------------------------------------------------------------

/** Pins, labels and wires that touch each other on one sheet. */
export interface Island {
  pins: Array<PlacedPin & { part: PlacedPart }>
  labels: NetLabel[]
  blockPins: Array<{ block: Block; name: string; at: Point }>
  /** Marks of pins that are left open on purpose. */
  unused: Point[]
  /** Their places in the sheet's list of wires. */
  wires: number[]
  /** Whether it leaves a bus. */
  tapped?: true
}

export interface Net {
  name: string
  /** Set when a label or a supply symbol gave the name. */
  named: boolean
  /** Where it is. A sheet that is used twice has it twice. */
  on: Array<{ use: SheetUse; island: Island }>
}

export interface NetPin {
  ref: string
  pin: string
}

// ---------------------------------------------------------------------------
// Groups of things that are connected
// ---------------------------------------------------------------------------

class Groups {
  private readonly above: number[] = []
  add(): number {
    return this.above.push(this.above.length) - 1
  }
  find(i: number): number {
    while (this.above[i] !== i) {
      this.above[i] = this.above[this.above[i]]
      i = this.above[i]
    }
    return i
  }
  join(a: number, b: number): void {
    // The first one stays on top, which keeps the order of the drawing
    const [first, second] = [this.find(a), this.find(b)].sort((x, y) => x - y)
    this.above[second] = first
  }
}

const keyOf = ([x, y]: Point): string => `${Math.round(x * STEPS_PER_MM)},${Math.round(y * STEPS_PER_MM)}`

/** Whether a position is on a line, its ends included. */
export function isOn([px, py]: Point, points: readonly Point[]): boolean {
  const s = (n: number): number => Math.round(n * STEPS_PER_MM)
  for (let i = 1; i < points.length; i++) {
    const [ax, ay, bx, by] = [s(points[i - 1][0]), s(points[i - 1][1]), s(points[i][0]), s(points[i][1])]
    const [x, y] = [s(px), s(py)]
    if (x < Math.min(ax, bx) || x > Math.max(ax, bx) || y < Math.min(ay, by) || y > Math.max(ay, by)) continue
    if ((bx - ax) * (y - ay) === (by - ay) * (x - ax)) return true
  }
  return false
}

/** Connects lines at their corners and ends, and what else is given at a position. */
class Touching {
  private readonly groups = new Groups()
  private readonly at = new Map<string, number>()
  constructor(
    private readonly lines: readonly (readonly Point[])[],
    dots: readonly Point[]
  ) {
    for (const line of lines) for (const p of line.slice(1)) this.groups.join(this.group(line[0]), this.group(p))
    for (const dot of dots) this.group(dot, true)
  }
  /** `anywhere`: also connects to the middle of a line. */
  group(p: Point, anywhere = false): number {
    const key = keyOf(p)
    let found = this.at.get(key)
    if (found == null) this.at.set(key, (found = this.groups.add()))
    if (anywhere) for (const line of this.lines) if (isOn(p, line)) this.groups.join(found, this.group(line[0]))
    return found
  }
  find(p: Point, anywhere = false): number {
    return this.groups.find(this.group(p, anywhere))
  }
}

// ---------------------------------------------------------------------------
// Buses: one line for many wires, such as D[0..7] or USB{D+ D-}
// ---------------------------------------------------------------------------

export interface BusMember {
  name: string
  /** What it is matched by where two buses with other names meet. */
  key: string
}

/** The wires in a bus of this name. Null when it is the name of a single wire. */
export function busMembers(name: string, groups: CircuitDesign['busGroups'], depth = 0): BusMember[] | null {
  // In a name, ~{RESET} has a line above it, and _{1} and ^{2} are small
  const vector = /^((?:[~^_]\{[^{}]*\}|[^{}[\]\s])*)\[(\d+)\.\.(\d+)\]([^{}[\]\s]*)$/.exec(name)
  if (vector != null) {
    const [, before, first, last, after] = vector
    const [a, b] = [Number(first), Number(last)]
    if (Math.abs(a - b) > 4096) return null
    const [low, high] = [Math.min(a, b), Math.max(a, b)]
    return Array.from({ length: high - low + 1 }, (_, i) => ({ name: `${before}${low + i}${after}`, key: String(i) }))
  }
  const group = /^((?:[~^_]\{[^{}]*\}|[^{}\s])*)(?<![~^_])\{((?:[^{}]|[~^_]\{[^{}]*\})*)\}$/.exec(name)
  if (group == null || depth > 8) return null
  const prefix = group[1] === '' ? '' : `${group[1]}.`
  const members = group[2].split(/[\s,]+/).filter(Boolean).flatMap((member): string[] => {
    if (Object.hasOwn(groups, member)) return busMembers(`{${groups[member].join(' ')}}`, groups, depth + 1)?.map((m) => m.name) ?? []
    return busMembers(member, groups, depth + 1)?.map((m) => m.name) ?? [member]
  })
  return members.map((member) => ({ name: `${prefix}${member}`, key: member }))
}

// ---------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------

/** What carries many wires on a sheet: the names given to one bus. */
interface BusIsland {
  labels: NetLabel[]
  blockPins: Array<{ block: Block; name: string }>
  /** What leaves it. Its label says which of the wires it is. */
  taps: Island[]
}

export interface SheetNets {
  islands: Island[]
  buses: BusIsland[]
}

/** What touches on one sheet. `unit` says which unit of a part is drawn, which can differ for each use of the sheet. */
export function touching(sheet: Sheet, { library, busGroups }: Pick<CircuitDesign, 'library' | 'busGroups'>, unit: (part: PlacedPart) => number = (part) => part.unit ?? 1): SheetNets {
  const onBus = (p: Point): boolean => sheet.buses.some((line) => isOn(p, line))
  const isBus = (name: string): boolean => busMembers(name, busGroups) != null
  const wires = new Touching([...sheet.wires, ...sheet.taps.map((tap) => tap.filter((p) => !onBus(p))).filter((tap) => tap.length === 2)], sheet.dots)
  const buses = new Touching([...sheet.buses, ...sheet.taps.filter((tap) => tap.every(onBus))], sheet.dots)
  if (sheet.buses.length > 0) for (const tap of sheet.taps.filter((t) => t.every(onBus))) for (const end of tap) buses.group(end, true)

  const islands = new Map<number, Island>()
  const island = (group: number): Island => {
    let found = islands.get(group)
    if (found == null) islands.set(group, (found = { pins: [], labels: [], blockPins: [], unused: [], wires: [] }))
    return found
  }
  const busIslands = new Map<number, BusIsland>()
  const bus = (p: Point): BusIsland => {
    const group = buses.find(p, true)
    let found = busIslands.get(group)
    if (found == null) busIslands.set(group, (found = { labels: [], blockPins: [], taps: [] }))
    return found
  }

  // A label can connect two wires, so all of them come before the first look at the groups
  const names = sheet.labels.filter((l) => !isBus(l.name))
  for (const l of names) wires.group(l.at, true)
  for (const l of sheet.labels.filter((x) => isBus(x.name))) buses.group(l.at, true)

  sheet.wires.forEach((line, i) => island(wires.find(line[0])).wires.push(i))
  for (const part of sheet.parts) {
    for (const placedPin of pinsOf(part, library.part[part.part].value, unit(part))) island(wires.find(placedPin.at)).pins.push({ ...placedPin, part })
  }
  for (const l of sheet.labels) (isBus(l.name) ? bus(l.at) : island(wires.find(l.at))).labels.push(l)
  for (const b of sheet.blocks) {
    for (const p of b.pins) {
      if (isBus(p.name)) bus(p.at).blockPins.push({ block: b, name: p.name })
      else island(wires.find(p.at)).blockPins.push({ block: b, name: p.name, at: p.at })
    }
  }
  for (const p of sheet.unused) island(wires.find(p)).unused.push(p)
  for (const [a, b] of sheet.taps) {
    const [aOn, bOn] = [onBus(a), onBus(b)]
    if (aOn === bOn) continue
    const wire = island(wires.find(aOn ? b : a))
    wire.tapped = true
    bus(aOn ? a : b).taps.push(wire)
  }
  return { islands: [...islands.values()].filter((i) => i.pins.length + i.labels.length + i.blockPins.length + i.unused.length + i.wires.length > 0), buses: [...busIslands.values()] }
}

// ---------------------------------------------------------------------------
// The whole design
// ---------------------------------------------------------------------------

/** A name that a wire has, and how much it counts when the wire has several. */
interface Name {
  text: string
  rank: number
}

const rankOf = (reach: NetLabel['reach'], depth: number): number => (reach === 'everywhere' ? 0 : (reach === 'sheet' ? 10 : 1000) + depth)

const deeper = (path: string, block: string): string => (path === '' ? block : `${path}/${block}`)

/** The names that a supply symbol or a chip gives the wires on its pins, connected everywhere or on this sheet. */
export function supplyName({ pin, drawn, part }: Island['pins'][number], { library }: Pick<CircuitDesign, 'library'>): { name: string; everywhere: boolean } | null {
  const { supply, value } = library.part[part.part].value
  if (pin.kind !== 'power-in') return null
  if (supply != null) {
    const name = part.value ?? value ?? pin.name
    return name !== '' ? { name, everywhere: supply === 'everywhere' } : null
  }
  // Old symbols of chips hide their supply pins, which are connected by name
  return drawn.hidden && pin.name !== '' ? { name: pin.name, everywhere: true } : null
}

export function findNets(design: CircuitDesign): Net[] {
  const { sheets, busGroups } = design
  const groups = new Groups()
  const scopes = new Map<string, number>()
  /** Everything that has this name in this place is connected. */
  const scope = (key: string): number => {
    let found = scopes.get(key)
    if (found == null) scopes.set(key, (found = groups.add()))
    return found
  }
  const everywhere = (name: string): number => scope(`everywhere ${name}`)
  const onSheet = (path: string, name: string): number => scope(`sheet ${path} ${name}`)
  const ofBlock = (path: string, name: string): number => scope(`block ${path} ${name}`)

  const found: Array<{ group: number; use: SheetUse; island: Island; names: Name[] }> = []
  const drawn = new Map<string, SheetNets>()
  const uses = sheetUses(design)
  /** Names that a bus gives the wires in it, which can be on another sheet. */
  const byBus: Array<{ group: number; name: Name }> = []

  for (const use of uses) {
    const { path } = use
    const sheet = sheets[use.sheet]
    const sameUnits = !sheet.parts.some((p) => Object.values(p.uses ?? {}).some((u) => u.unit != null))
    const { islands, buses } = (sameUnits ? drawn.get(use.sheet) : undefined) ?? touching(sheet, design, (p) => unitAt(p, path))
    if (sameUnits) drawn.set(use.sheet, { islands, buses })
    const inside = `/${use.names.map((n) => `${n}/`).join('')}`
    const depth = use.names.length

    for (const island of islands) {
      const group = groups.add()
      const names: Name[] = []
      const give = (name: string, reach: NetLabel['reach'], rank: number): void => {
        groups.join(group, onSheet(path, name))
        if (reach === 'everywhere') groups.join(group, everywhere(name))
        if (reach === 'block') groups.join(group, ofBlock(path, name))
        names.push({ text: reach === 'everywhere' ? name : `${inside}${name}`, rank })
      }
      for (const { name, reach } of island.labels) give(name, reach, rankOf(reach, depth))
      for (const pin of island.pins) {
        const supply = supplyName(pin, design)
        if (supply != null) give(supply.name, supply.everywhere ? 'everywhere' : 'sheet', supply.everywhere ? 1 : 9)
      }
      for (const { block, name } of island.blockPins) {
        groups.join(group, ofBlock(deeper(path, block.id), name))
        names.push({ text: `${inside}${block.name}/${name}`, rank: 2000 + depth })
      }
      found.push({ group, use, island, names })
    }

    for (const { labels, blockPins, taps } of buses) {
      const members = [
        ...labels.map((l) => ({ list: busMembers(l.name, busGroups) ?? [], reach: l.reach, at: path, before: l.reach === 'everywhere' ? '' : inside })),
        ...blockPins.map((p) => ({ list: busMembers(p.name, busGroups) ?? [], reach: null, at: deeper(path, p.block.id), before: `${inside}${p.block.name}/` }))
      ]
      // Buses of other names that meet are matched wire by wire
      const byKey = new Map<string, number>()
      const tapped = new Set(taps.flatMap((island) => island.labels.map((l) => l.name)))
      for (const { list, reach, at, before } of members) {
        for (const { name, key } of list) {
          const group = reach == null ? ofBlock(at, name) : onSheet(at, name)
          if (reach === 'everywhere') groups.join(group, everywhere(name))
          if (reach === 'block') groups.join(group, ofBlock(at, name))
          byBus.push({ group, name: { text: `${before}${name}`, rank: reach == null ? 2000 + depth : rankOf(reach, depth) } })
          if (reach == null && tapped.has(name)) groups.join(group, onSheet(path, name))
          const other = byKey.get(key)
          if (other != null) groups.join(group, other)
          else byKey.set(key, group)
        }
      }
    }
  }

  const nets = new Map<number, Net & { names: Name[] }>()
  for (const { group, use, island, names } of found) {
    const top = groups.find(group)
    const net = nets.get(top)
    if (net == null) nets.set(top, { name: '', named: false, on: [{ use, island }], names })
    else {
      net.on.push({ use, island })
      net.names.push(...names)
    }
  }
  for (const { group, name } of byBus) nets.get(groups.find(group))?.names.push(name)
  return [...nets.values()].map(({ on, names }) => {
    const best = names.reduce<Name | null>((a, b) => (a == null || b.rank < a.rank || (b.rank === a.rank && b.text < a.text) ? b : a), null)
    return { name: best?.text ?? nameOfPins(on), named: best != null, on }
  })
}

/** Whether it is a real part. Supply symbols, and a drawing with a label such as #SYM1, are not. */
export const isReal = (ref: string | undefined, part: PartValue): ref is string => ref != null && ref !== '' && !ref.startsWith('#') && part.supply == null

const inOrder = new Intl.Collator('en', { numeric: true }).compare

/** The pins on a net, each once, without supply symbols. */
export function netPins({ on }: Pick<Net, 'on'>, design: CircuitDesign): NetPin[] {
  const pins = new Map<string, NetPin>()
  for (const { use, island } of on) {
    for (const { part, pin } of island.pins) {
      const ref = refAt(part, use.path)
      if (isReal(ref, design.library.part[part.part].value)) pins.set(`${ref} ${pin.number}`, { ref, pin: pin.number })
    }
  }
  return [...pins.values()].sort((a, b) => inOrder(a.ref, b.ref) || inOrder(a.pin, b.pin))
}

/** A net without a name is called after its first pin. */
function nameOfPins(on: Net['on']): string {
  const pins = on
    .flatMap(({ use, island }) => island.pins.map(({ part, pin }) => ({ ref: refAt(part, use.path) ?? '?', pin })))
    .sort((a, b) => inOrder(a.ref, b.ref) || inOrder(a.pin.number, b.pin.number))
  if (pins.length === 0) return 'Empty wire'
  const [{ ref, pin }] = pins
  return `${pins.length === 1 ? 'Open' : 'Net'}-${ref}-${pin.name !== '' ? pin.name : pin.number}`
}

/** The parts and connections of a design, as an item for other tools. */
export function circuitItem(design: CircuitDesign, file?: CircuitItem['file']): CircuitItem {
  const parts = new Map<string, CircuitItem['parts'][number]>()
  for (const use of sheetUses(design)) {
    for (const part of design.sheets[use.sheet].parts) {
      const kept = design.library.part[part.part]
      const ref = refAt(part, use.path)
      // The units of one part have the same label
      if (!isReal(ref, kept.value) || parts.has(ref)) continue
      const value = part.value ?? kept.value.value
      const footprint = part.footprint ?? (typeof kept.value.footprint === 'string' ? kept.value.footprint : undefined)
      parts.set(ref, {
        ref,
        ...(value != null && value !== '' ? { value } : {}),
        ...(footprint != null ? { footprint } : {}),
        ...(part.leaveOut != null ? { leaveOut: part.leaveOut } : {}),
        part: { id: part.part, version: kept.version }
      })
    }
  }
  const nets = findNets(design).map((net) => ({ name: net.name, pins: netPins(net, design) })).filter((net) => net.pins.length > 0)
  return { name: design.name, ...(file != null ? { file } : {}), parts: [...parts.values()].sort((a, b) => inOrder(a.ref, b.ref)), nets: nets.sort((a, b) => inOrder(a.name, b.name)) }
}
