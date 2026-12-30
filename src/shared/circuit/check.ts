import { blockNames } from './blocks'
import { pinsOf, refAt, sheetUses, symbolOf, unitAt, type CircuitDesign, type NetLabel, type PlacedPart, type SheetUse } from './design'
import { findNets, isOn, isReal, supplyName, type Island, type Net } from './nets'
import { CHECK_RULES, clashOf, GIVES_SIGNAL, type CheckRule, type Severity } from './rules'
import { GRID, STEPS_PER_MM, type Point } from './symbol'

// ---------------------------------------------------------------------------
// The wiring check. It finds what KiCad's electrical rules check finds, and
// says it in plain words.
// ---------------------------------------------------------------------------

export interface Problem {
  rule: CheckRule
  severity: Severity
  /** What is wrong and what to do about it. */
  text: string
  /** The use of a sheet it is on, as in `SheetUse`. */
  path: string
  /** Where it is on that sheet. The first is the thing the text is about. */
  at: Point[]
}

type Pin = Island['pins'][number]
interface PinOnNet extends Pin {
  use: SheetUse
  island: Island
  ref: string
}

const keyOf = ([x, y]: Point): string => `${Math.round(x * STEPS_PER_MM)},${Math.round(y * STEPS_PER_MM)}`
const isOffGrid = (p: Point): boolean => p.some((n) => Math.abs(n / GRID - Math.round(n / GRID)) > 0.001)

export function checkWiring(design: CircuitDesign): Problem[] {
  const problems: Problem[] = []
  const add = (rule: CheckRule, use: SheetUse, at: Point[], text: string, usual: Severity = CHECK_RULES[rule].severity): void => {
    const severity = design.check?.[rule] ?? usual
    if (severity !== 'off') problems.push({ rule, severity, text, path: use.path, at })
  }
  const uses = sheetUses(design)
  const nets = findNets(design)
  const seen = new Set<string>()
  for (const use of uses) {
    // What a sheet looks like is the same wherever it is used
    if (!seen.has(use.sheet)) checkSheet(design, use, add)
    seen.add(use.sheet)
  }
  for (const net of nets) checkNet(design, net, add)
  checkTwoNames(design, nets, add)
  checkNames(design, nets, add)
  checkParts(design, uses, add)
  // As a person reads: sheet by sheet, the worst first, and then from the top left
  const order = new Map(uses.map((use, i) => [use.path, i]))
  const rank = (p: Problem): number => (order.get(p.path) ?? 0) * 2 + (p.severity === 'error' ? 0 : 1)
  return problems.sort((a, b) => rank(a) - rank(b) || a.at[0][1] - b.at[0][1] || a.at[0][0] - b.at[0][0])
}

type Add = (rule: CheckRule, use: SheetUse, at: Point[], text: string, usual?: Severity) => void

// ---------------------------------------------------------------------------
// One connection
// ---------------------------------------------------------------------------

function checkNet(design: CircuitDesign, net: Net, add: Add): void {
  const called = net.named ? `"${net.name}"` : 'this wire'
  const pins = net.on.flatMap(({ use, island }) => island.pins.map((pin): PinOnNet => ({ ...pin, use, island, ref: refAt(pin.part, use.path) ?? '' })))
  // Pins of one part that lie on each other are one pin
  const placesOf = (some: PinOnNet[]): number => new Set(some.map(({ use, part, at }) => `${use.path} ${part.id} ${keyOf(at)}`)).size
  const places = placesOf(pins)
  const isOpen = net.on.some(({ island }) => island.unused.length > 0)
  const nameOf = ({ pin, ref, part }: Omit<PinOnNet, 'island' | 'use'>): string => {
    const { name, value: { supply, value } } = design.library.part[part.part]
    if (supply != null) return `The supply symbol ${part.value ?? value ?? (pin.name !== '' ? pin.name : name)}`
    const pinName = pin.name !== '' && pin.name !== pin.number ? ` (${pin.name})` : ''
    return `Pin ${pin.number}${pinName} of ${ref === '' ? 'a part without a label' : ref}`
  }
  const small = (text: string): string => `${text[0].toLowerCase()}${text.slice(1)}`

  for (const { use, island } of net.on) {
    const { labels, wires, blockPins, unused } = island
    const sheet = design.sheets[use.sheet]
    if (island.pins.length + labels.length + blockPins.length === 0) {
      if (wires.length > 0 && !island.tapped) add('loose-wire', use, wires.flatMap((i) => sheet.wires[i]), 'This wire leads from nothing to nothing. Connect it to a pin, or delete it.')
      if (unused.length > 0) add('unused-alone', use, unused, 'This mark says that a pin is unused, but there is no pin here. Delete it, or put it on a pin.')
    }
  }

  const labelled = net.on.filter(({ island }) => island.labels.length > 0)
  for (const [, here] of Map.groupBy(net.on, ({ use }) => use.path)) {
    if (here.some(({ island }) => island.pins.length + island.blockPins.length > 0)) continue
    for (const { use, island } of here) {
      for (const label of island.labels) add('loose-label', use, [label.at], `The label "${label.name}" leads to no pin on this sheet. Put it on the wire of a pin, or delete it.`)
    }
  }
  if (labelled.length > 0 && places === 1 && !isOpen) {
    const [{ use, island }] = labelled
    add('lonely-label', use, [island.labels[0].at], `The label "${island.labels[0].name}" connects ${small(nameOf(pins[0]))} to nothing. Add the same label where the wire goes on, or check how both are written.`)
  }

  const live = pins.filter(({ pin }) => pin.kind !== 'free')
  if (live.length === 0) return
  for (const { use, island } of net.on.filter((o) => o.island.unused.length > 0)) {
    const here = live.filter((p) => p.island === island && p.use === use)
    const isSupply = (p: PinOnNet): boolean => design.library.part[p.part.part].value.supply != null
    // Pins that only take power are often tied to it for safety, which is no use of them
    if (here.some(isSupply) && here.every(({ pin }) => pin.kind === 'power-in')) continue
    const others = placesOf(live.filter((p) => p.use === use)) - 1
    if (others > 0) add('not-connected-used', use, island.unused, `This mark says that the pin is unused, but it is connected to ${others === 1 ? 'another pin' : 'other pins'}. Delete the mark, or the wire.`)
  }
  const used = live.filter(({ pin }) => pin.kind !== 'not-connected')
  if (used.length > 0 || live.length < pins.length) {
    for (const pin of live) if (pin.pin.kind === 'not-connected') add('not-connected-used', pin.use, [pin.at], `${nameOf(pin)} must stay unconnected, but there is a wire on it. The data sheet of the part says so. Remove the wire.`)
  }
  const first = used.at(0)
  if (first == null) return
  const leadsOn = labelled.length > 0 || net.on.some(({ island }) => island.blockPins.length > 0 || island.tapped === true)
  if (!isOpen && placesOf(used) === 1 && !leadsOn && places === placesOf(live)) add('open-pin', first.use, [first.at], `${nameOf(first)} isn't connected to anything. Connect it, or mark it as unused.`)
  else {
    for (const { use, island } of net.on) {
      const [pin, more] = island.pins
      if (pin == null || more != null || design.library.part[pin.part.part].value.supply == null || island.labels.length + island.blockPins.length + island.unused.length + island.wires.length > 0 || island.tapped) continue
      add('open-pin', use, [pin.at], `${nameOf({ ...pin, ref: '' })} isn't connected to anything. Connect it, or delete it.`)
    }
  }

  const shown = (list: PinOnNet[]): PinOnNet | undefined => list.find((p) => !p.drawn.hidden && isReal(p.ref, design.library.part[p.part.part].value)) ?? list.find((p) => !p.drawn.hidden) ?? list[0]
  // What is left open on purpose needs nothing
  const hungry = isOpen ? undefined : shown(live.filter(({ pin }) => pin.kind === 'power-in'))
  const deaf = isOpen ? undefined : shown(live.filter(({ pin }) => pin.kind === 'input'))
  if (hungry != null) {
    if (!live.some(({ pin }) => pin.kind === 'power-out')) add('no-power', hungry.use, [hungry.at], `${nameOf(hungry)} needs power, but nothing on ${called} says that it gives power. Connect a supply. When power comes in through a connector, add the symbol "Power comes in here" to the wire.`)
  } else if (deaf != null && !live.some(({ pin }) => GIVES_SIGNAL.has(pin.kind))) {
    add('no-signal', deaf.use, [deaf.at], `${nameOf(deaf)} is an input, but nothing on ${called} gives it a signal. Connect it to an output, or to a fixed level such as ground.`)
  }

  for (const { a, b, severity } of clashes(used)) {
    const same = a.pin.kind === b.pin.kind
    const end = severity === 'error' ? 'Connected like this, they work against each other, which can damage them.' : 'They may work against each other. Compare their data sheets.'
    add('clash', a.use, [a.at, ...(a.use === b.use ? [b.at] : [])], `${nameOf(a)} ${DOES[a.pin.kind]}, and ${small(nameOf(b))} ${DOES[b.pin.kind]}${same ? ' too' : ''}. ${end}`, severity)
  }
}

const DOES: Record<Pin['pin']['kind'], string> = {
  input: 'is an input',
  output: 'is an output',
  bidirectional: 'is both an input and an output',
  'tri-state': 'is an output that can be switched off',
  passive: 'is passive',
  free: 'is free',
  unspecified: 'is of an unknown kind',
  'power-in': 'takes power',
  'power-out': 'gives power',
  'open-collector': 'is an output that only pulls down',
  'open-emitter': 'is an output that only pulls up',
  'not-connected': 'must stay unconnected'
}

const listed = (list: string[]): string => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`)

/** Where two kinds clash, the first of them is the one to look at. */
const BLAMED = ['unspecified', 'bidirectional', 'tri-state', 'open-collector', 'open-emitter', 'output', 'power-out', 'power-in', 'input', 'passive'] as const

interface Clash {
  a: PinOnNet
  b: PinOnNet
  severity: Severity
}

/** Every pin that clashes, said once, with the nearest pin it clashes with. Not every pair, which can be thousands. */
function clashes(pins: PinOnNet[]): Clash[] {
  const partners = new Map<PinOnNet, Map<PinOnNet, Severity>>()
  const pair = (a: PinOnNet, b: PinOnNet, severity: Severity): void => void partners.set(a, (partners.get(a) ?? new Map<PinOnNet, Severity>()).set(b, severity))
  const byKind = Map.groupBy(pins, (p) => p.pin.kind)
  for (const [kind, some] of byKind) {
    for (const [otherKind, others] of byKind) {
      const severity = clashOf(kind, otherKind)
      if (severity == null) continue
      for (const a of some) for (const b of others) if (a !== b && !(a.ref !== '' && a.ref === b.ref && a.pin.number === b.pin.number)) pair(a, b, severity)
    }
  }
  const far = (a: PinOnNet, b: PinOnNet): number => (a.use === b.use ? 0 : 1e6) + Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1])
  const found: Clash[] = []
  for (const kind of BLAMED) {
    for (const a of byKind.get(kind) ?? []) {
      const others = [...(partners.get(a) ?? [])]
      if (others.length === 0) continue
      const [b, severity] = others.reduce((best, o) => (far(a, o[0]) < far(a, best[0]) ? o : best))
      found.push({ a, b, severity })
      for (const [other] of others) partners.get(other)?.delete(a)
    }
  }
  return found
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

function checkTwoNames(design: CircuitDesign, nets: Net[], add: Add): void {
  const told = new Set<string>()
  for (const { use, island } of nets.flatMap((net) => net.on)) {
    const names = new Map<string, Point>()
    for (const l of island.labels) if (!names.has(l.name)) names.set(l.name, l.at)
    for (const pin of island.pins) {
      const supply = supplyName(pin, design)?.name
      if (supply != null && !names.has(supply)) names.set(supply, pin.at)
    }
    // A sheet that is used twice has it once
    const key = `${use.sheet} ${[...names.values()].map(keyOf).join(' ')}`
    if (names.size < 2 || told.has(key)) continue
    told.add(key)
    add('two-names', use, [...names.values()], `This wire has the names ${listed([...names.keys()].map((n) => `"${n}"`))}. That is allowed, and connects everything with these names. If it is a mistake, a label or a wire is in the wrong place.`)
  }
}

function checkNames(design: CircuitDesign, nets: Net[], add: Add): void {
  const labels = nets.flatMap((net) => net.on.flatMap(({ use, island }) => island.labels.map((label) => ({ net, use, label }))))
  const byName = new Map<string, typeof labels>()
  for (const entry of labels) {
    const key = entry.label.name.toLowerCase()
    byName.set(key, [...(byName.get(key) ?? []), entry])
  }
  const supplies = new Map<string, Set<Net>>()
  for (const net of nets) {
    for (const pin of net.on.flatMap(({ island }) => island.pins)) {
      const supply = supplyName(pin, design)
      if (supply?.everywhere === true) supplies.set(supply.name, (supplies.get(supply.name) ?? new Set<Net>()).add(net))
    }
  }
  const reaches = (a: NetLabel['reach'], b: NetLabel['reach']): boolean => a === 'everywhere' || b === 'everywhere'
  for (const entries of byName.values()) {
    const told = new Set<string>()
    entries.forEach((a, i) => {
      for (const b of entries.slice(i + 1)) {
        const [first, second] = [a.label, b.label]
        if (first.name === second.name || !(a.use === b.use || reaches(first.reach, second.reach))) continue
        const key = [first.name, second.name].sort().join(' ')
        if (told.has(key)) continue
        told.add(key)
        add('alike-names', a.use, [first.at, ...(a.use === b.use ? [second.at] : [])], `"${first.name}" and "${second.name}" look alike, but are two names. If they should be connected, write both the same way.`)
      }
    })
    for (const { use, label, net } of entries) {
      if (label.reach !== 'sheet' || told.has(`${use.path} ${label.name}`)) continue
      const isLabel = entries.some((e) => e.label.reach === 'everywhere' && e.label.name === label.name)
      if (!isLabel && !supplies.has(label.name)) continue
      told.add(`${use.path} ${label.name}`)
      const isJoined = supplies.get(label.name)?.has(net) === true || entries.some((e) => e.label.reach === 'everywhere' && e.label.name === label.name && e.net === net)
      const other = isLabel ? 'Another label' : 'A supply symbol'
      add('same-name-apart', use, [label.at], `This label "${label.name}" reaches only this sheet. ${other} "${label.name}" reaches every sheet, ${isJoined ? 'and is on this sheet too, which connects the two' : 'and the two are not connected'}. Give one of them another name, or use the same kind for both.`)
    }
  }
}

// ---------------------------------------------------------------------------
// The drawing itself
// ---------------------------------------------------------------------------

function checkSheet(design: CircuitDesign, use: SheetUse, add: Add): void {
  const sheet = design.sheets[use.sheet]
  const pinPlaces = (part: PlacedPart): Point[] => pinsOf(part, design.library.part[part.part].value, unitAt(part, use.path)).map((p) => p.at)
  const joints = new Map<string, number>()
  const count = (p: Point): void => void joints.set(keyOf(p), (joints.get(keyOf(p)) ?? 0) + 1)
  for (const line of [...sheet.wires, ...sheet.buses]) for (const p of line) count(p)
  for (const p of [...sheet.dots, ...sheet.unused, ...sheet.labels.map((l) => l.at), ...sheet.blocks.flatMap((b) => b.pins.map((x) => x.at)), ...sheet.taps.flat()]) count(p)
  for (const part of sheet.parts) for (const p of pinPlaces(part)) count(p)
  for (const line of sheet.wires) {
    for (const [end, next] of [[line[0], line[1]], [line[line.length - 1], line[line.length - 2]]]) {
      if (joints.get(keyOf(end)) === 1) add('open-end', use, [end, next], `This end of the wire is open. ${sheet.wires.some((l) => l !== line && isOn(end, l)) ? 'It touches another one, but without a dot they are not connected. Add a dot' : 'Connect it'}, or shorten the wire.`)
    }
  }
  for (const label of sheet.labels) {
    const under = sheet.wires.filter((line) => isOn(label.at, line) && !line.some((p) => keyOf(p) === keyOf(label.at)))
    if (under.length > 1) add('label-on-crossing', use, [label.at], `The label "${label.name}" is where ${under.length} wires cross, so it connects them. Move it along its own wire.`)
  }
  for (const part of sheet.parts) {
    const off = pinPlaces(part).filter(isOffGrid)
    if (off.length > 0) add('off-grid', use, off, `The pins of ${part.ref ?? 'this symbol'} aren't on the grid, so wires can miss them. Move it a little.`)
  }
  for (const [lines, what] of [[sheet.wires, 'wire'], [sheet.buses, 'bus'], [sheet.taps, 'wire']] as const) {
    for (const line of lines) {
      const off = line.filter(isOffGrid)
      if (off.length > 0) add('off-grid', use, off, `This ${what} isn't on the grid, so others can miss it.`)
    }
  }
  for (const block of sheet.blocks) {
    const inside = new Set(blockNames(design.sheets[block.sheet]).map((n) => n.name))
    const outside = new Set(block.pins.map((p) => p.name))
    const lost = block.pins.filter((p) => !inside.has(p.name))
    if (lost.length > 0) add('block-pins', use, lost.map((p) => p.at), `The block "${block.name}" has ${lost.length === 1 ? 'the pin' : 'the pins'} ${listed(lost.map((p) => `"${p.name}"`))}, but its sheet has no such ${lost.length === 1 ? 'label' : 'labels'}. Nothing inside is connected to it.`)
    const missing = [...inside].filter((name) => !outside.has(name))
    if (missing.length > 0) add('block-pins', use, [block.at], `The sheet of the block "${block.name}" has ${missing.length === 1 ? 'the label' : 'the labels'} ${listed(missing.map((n) => `"${n}"`))}, but the block has no such ${missing.length === 1 ? 'pin' : 'pins'}.`)
  }
}

// ---------------------------------------------------------------------------
// Parts and their labels
// ---------------------------------------------------------------------------

const isNumbered = (ref: string): boolean => /\d$/.test(ref)

function checkParts(design: CircuitDesign, uses: SheetUse[], add: Add): void {
  const byRef = new Map<string, Array<{ use: SheetUse; part: PlacedPart; unit: number }>>()
  for (const use of uses) {
    for (const part of design.sheets[use.sheet].parts) {
      const { value } = design.library.part[part.part]
      const ref = refAt(part, use.path)
      if (value.supply != null || ref?.startsWith('#') === true) continue
      if (ref == null || !isNumbered(ref)) {
        if (value.pins.length > 0) add('no-ref', use, [part.at], `This part has no number in its label${ref != null && ref !== '' ? ` "${ref}"` : ''}, so lists and boards can't tell it apart. Give it one, such as ${(ref ?? 'U').replace(/\?+$/, '') || 'U'}1.`)
        continue
      }
      byRef.set(ref, [...(byRef.get(ref) ?? []), { use, part, unit: unitAt(part, use.path) }])
    }
  }
  for (const [ref, all] of byRef) {
    all.forEach((one, i) => {
      const other = all.slice(0, i).find((o) => o.unit === one.unit)
      if (other != null) add('same-ref', one.use, [one.part.at, ...(other.use === one.use ? [other.part.at] : [])], `Two parts have the label ${ref}. Give one of them another number.`)
    })
    const [{ use, part }] = all
    const { pins } = symbolOf(design.library.part[part.part].value)
    const powered = new Set(design.library.part[part.part].value.pins.filter((p) => p.kind === 'power-in').map((p) => p.number))
    const units = new Set(pins.flatMap((p) => p.unit ?? []))
    const missing = [...units].filter((unit) => !all.some((o) => o.unit === unit)).sort((a, b) => a - b)
    if (missing.length > 0) add('missing-unit', use, [part.at], `${ref} has ${units.size} units, but ${missing.length === 1 ? `unit ${missing[0]} isn't` : `the units ${listed(missing.map(String))} aren't`} on any sheet. Add ${missing.length === 1 ? 'it' : 'them'}, so that no pin of the part is forgotten.`, pins.some((p) => missing.includes(p.unit ?? 0) && powered.has(p.pin)) ? 'error' : 'warning')
  }
}
