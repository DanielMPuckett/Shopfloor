import * as React from 'react'

export const PIN_KINDS = ['Power in', 'Ground', 'Input', 'Output', 'Both ways'] as const
export type PinKind = (typeof PIN_KINDS)[number]
export type PinSide = 'Left' | 'Right'

export interface Pin {
  id: string
  number: string
  name: string
  kind: PinKind
  side: PinSide
}

export interface PartDefinition {
  id: string
  name: string
  value: string
  /** Letter in front of the part's number, for example U in U4. */
  prefix: string
  savedIn: 'This project' | 'All my projects'
  pins: Pin[]
}

/** Where a pin can go on the prototype's one sheet. */
export const NETS = ['5 V', '3.3 V', 'Ground', 'Clock', 'Data'] as const

export interface PlacedPart {
  /** For example U4. */
  id: string
  /** The part as it was when it was placed, so later edits don't change the drawing by surprise. */
  part: PartDefinition
  /** Pin id to net name. A pin that is missing here is not connected. */
  nets: Record<string, string>
}

let nextId = 0
export const newId = (): string => `new-${(nextId += 1)}`

const twoPins = (id: string, name: string, value: string, prefix: string): PartDefinition => ({
  id, name, value, prefix, savedIn: 'This project',
  pins: [
    { id: 'a', number: '1', name: 'A', kind: 'Both ways', side: 'Left' },
    { id: 'b', number: '2', name: 'B', kind: 'Both ways', side: 'Right' }
  ]
})

export const BUILT_IN: PartDefinition[] = [
  twoPins('res10', 'Resistor', '10 kΩ', 'R'),
  twoPins('led', 'LED', 'Green', 'D'),
  twoPins('button', 'Push button', 'Normally open', 'SW'),
  {
    id: 'sensor3', name: 'Three-pin sensor', value: 'Analog', prefix: 'U', savedIn: 'This project',
    pins: [
      { id: 'a', number: '1', name: 'Supply', kind: 'Power in', side: 'Left' },
      { id: 'b', number: '2', name: 'Ground', kind: 'Ground', side: 'Left' },
      { id: 'c', number: '3', name: 'Signal', kind: 'Output', side: 'Right' }
    ]
  },
  {
    id: 'sensor4', name: 'Four-pin sensor', value: 'Clock and data', prefix: 'U', savedIn: 'This project',
    pins: [
      { id: 'a', number: '1', name: 'Supply', kind: 'Power in', side: 'Left' },
      { id: 'b', number: '2', name: 'Ground', kind: 'Ground', side: 'Left' },
      { id: 'c', number: '3', name: 'Clock', kind: 'Input', side: 'Right' },
      { id: 'd', number: '4', name: 'Data', kind: 'Both ways', side: 'Right' }
    ]
  }
]

export function blankPart(): PartDefinition {
  return {
    id: newId(), name: '', value: '', prefix: 'U', savedIn: 'This project',
    pins: [{ id: newId(), number: '1', name: '', kind: 'Power in', side: 'Left' }]
  }
}

export function copyOf(part: PartDefinition): PartDefinition {
  return { ...part, id: newId(), name: `${part.name} copy`, pins: part.pins.map((p) => ({ ...p })) }
}

/** The first thing wrong with a part, or null when it can be saved. */
export function partProblem(part: PartDefinition, others: PartDefinition[]): string | null {
  if (part.name.trim() === '') return 'Give the part a name.'
  if (others.some((o) => o.id !== part.id && o.name.trim().toLowerCase() === part.name.trim().toLowerCase())) return `You already have a part called ${part.name.trim()}.`
  if (!/^[A-Za-z]{1,3}$/.test(part.prefix)) return 'The label needs one to three letters, such as U or SW.'
  if (part.pins.length === 0) return 'Add at least one pin.'
  const blank = part.pins.find((p) => p.name.trim() === '' || p.number.trim() === '')
  if (blank != null) return blank.number.trim() === '' ? 'Every pin needs a number.' : `Pin ${blank.number} needs a name.`
  const twice = part.pins.find((p, i) => part.pins.some((q, j) => j < i && q.number.trim() === p.number.trim()))
  return twice != null ? `Two pins have the number ${twice.number}.` : null
}

export function samePart(a: PartDefinition, b: PartDefinition): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function openPins(placed: PlacedPart[]): { part: PlacedPart; pin: Pin }[] {
  return placed.flatMap((part) => part.part.pins.filter((pin) => part.nets[pin.id] == null).map((pin) => ({ part, pin })))
}

/** A supply pin without a supply, a ground pin that isn't on ground, or an output held at a fixed voltage. */
export function wrongPins(placed: PlacedPart[]): { part: PlacedPart; pin: Pin }[] {
  return placed.flatMap((part) =>
    part.part.pins
      .filter((pin) => {
        const net = part.nets[pin.id]
        if (net == null) return false
        return (pin.kind === 'Ground' && net !== 'Ground') || (pin.kind === 'Power in' && !net.endsWith(' V')) || (pin.kind === 'Output' && (net === 'Ground' || net.endsWith(' V')))
      })
      .map((pin) => ({ part, pin }))
  )
}

export interface PartsState {
  mine: PartDefinition[]
  placed: PlacedPart[]
  save: (part: PartDefinition) => void
  remove: (id: string) => void
  place: (part: PartDefinition) => string
  takeOff: (id: string) => void
  connect: (placedId: string, pinId: string, net: string | null) => void
  /** Brings a placed part up to date and returns its label, which changes with the part's own label letters. */
  update: (placedId: string) => string
  /** The part being made or changed, kept so it survives a visit to another tool. */
  draft: PartDefinition | null
  setDraft: (part: PartDefinition | null) => void
}

/** Labels the original circuit already uses. */
const TAKEN = ['J1', 'U1', 'U2', 'U3', 'C1', 'C2']

function freeLabel(prefix: string, placed: PlacedPart[]): string {
  const used = [...TAKEN, ...placed.map((p) => p.id)]
  let n = 1
  while (used.includes(`${prefix}${n}`)) n += 1
  return `${prefix}${n}`
}

export function useParts(onChange?: () => void, start?: { mine: PartDefinition[]; placed: PlacedPart[] }): PartsState {
  const [draft, setDraft] = React.useState<PartDefinition | null>(null)
  const [mine, setMine] = React.useState<PartDefinition[]>(start?.mine ?? [])
  const [placed, setPlaced] = React.useState<PlacedPart[]>(start?.placed ?? [])

  function changeDrawing(next: PlacedPart[]): void {
    setPlaced(next)
    onChange?.()
  }

  return {
    mine,
    placed,
    save: (part) => {
      const clean = { ...part, name: part.name.trim(), prefix: part.prefix.toUpperCase() }
      setMine((all) => (all.some((p) => p.id === part.id) ? all.map((p) => (p.id === part.id ? clean : p)) : [...all, clean]))
    },
    remove: (id) => setMine((all) => all.filter((p) => p.id !== id)),
    place: (part) => {
      const id = freeLabel(part.prefix, placed)
      changeDrawing([...placed, { id, part, nets: {} }])
      return id
    },
    takeOff: (id) => changeDrawing(placed.filter((p) => p.id !== id)),
    connect: (placedId, pinId, net) =>
      changeDrawing(
        placed.map((p) => {
          if (p.id !== placedId) return p
          const nets = { ...p.nets }
          if (net == null) delete nets[pinId]
          else nets[pinId] = net
          return { ...p, nets }
        })
      ),
    update: (placedId) => {
      const old = placed.find((p) => p.id === placedId)
      const latest = mine.find((m) => m.id === old?.part.id)
      if (old == null || latest == null) return placedId
      const id = latest.prefix === old.part.prefix ? old.id : freeLabel(latest.prefix, placed)
      // A pin that is gone takes its connection with it
      const nets = Object.fromEntries(Object.entries(old.nets).filter(([pin]) => latest.pins.some((p) => p.id === pin)))
      changeDrawing(placed.map((p) => (p === old ? { id, part: latest, nets } : p)))
      return id
    },
    draft,
    setDraft
  }
}
