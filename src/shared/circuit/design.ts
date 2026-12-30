import { parse } from 'yaml'
import { z } from 'zod'
import { entryId, partValue, type PartPin, type PartValue } from '../item-types'
import { yamlText } from '../library/yaml'
import { RULE_IDS } from './rules'
import { boxSymbol, drawing, placed, point, type PartSymbol, type Point, type SymbolPin } from './symbol'

// ---------------------------------------------------------------------------
// The file of the Schematic editor, `*.circuit.yaml` (docs/adr/ADR-024). All
// sheets are in one file. It keeps a copy of every part it uses (ADR-020).
// Positions are in millimetres from the top left corner, with y going down.
// What is connected isn't in the file: nets.ts works it out from the drawing.
// ---------------------------------------------------------------------------

export const CIRCUIT_FILE = '.circuit.yaml'
/** The sheet everything starts from. */
export const MAIN = 'main'

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'must be letters, digits, "-" and "_"')
const name = z.string().min(1)
const turn = z.union([z.literal(90), z.literal(180), z.literal(270)]).optional()
const align = z.enum(['left', 'right']).optional()

const partText = z.strictObject({ at: point, turn: z.literal(90).optional(), align, hide: z.literal(true).optional() })
export type PartText = z.infer<typeof partText>

const placedPart = z.strictObject({
  id,
  /** The library entry it is a copy of. */
  part: entryId,
  /** Its label, such as R1. A supply symbol has none. */
  ref: z.string().optional(),
  value: z.string().optional(),
  at: point,
  turn,
  mirror: z.enum(['x', 'y']).optional(),
  /** Which of several units, such as the second gate of a chip. */
  unit: z.number().int().positive().optional(),
  style: z.number().int().positive().optional(),
  /** Its label and unit where the sheet is used more than once, by the blocks that lead there: `left/filter`. */
  uses: z.record(z.string(), z.strictObject({ ref: z.string(), unit: z.number().int().positive().optional() })).optional(),
  footprint: z.string().optional(),
  fields: z.record(name, z.string()).optional(),
  /** The role of a pin that has several, by its number. */
  roles: z.record(z.string(), name).optional(),
  leaveOut: z.array(z.enum(['fitting', 'parts-list', 'board', 'simulation'])).optional(),
  /** Where its label and value are, when they were moved. From the sheet's corner. */
  texts: z.strictObject({ ref: partText.optional(), value: partText.optional() }).optional()
})
export type PlacedPart = z.infer<typeof placedPart>

const signal = z.enum(['input', 'output', 'both', 'passive']).optional()

const label = z.strictObject({
  /** Connects to the same name on this sheet, on every sheet, or to the pin of the block that shows this sheet. */
  reach: z.enum(['sheet', 'everywhere', 'block']),
  name,
  at: point,
  turn,
  signal
})
export type NetLabel = z.infer<typeof label>

const blockPin = z.strictObject({ name, at: point, signal })
/** A sheet shown as one part of another sheet. The same sheet can be shown many times. */
const block = z.strictObject({
  id,
  sheet: entryId,
  name,
  at: point,
  size: point,
  pins: z.array(blockPin).default([]),
  leaveOut: placedPart.shape.leaveOut
})
export type Block = z.infer<typeof block>

const note = z.strictObject({ text: z.string(), at: point, turn: z.literal(90).optional(), align, size: z.number().positive().optional(), /** Drawn as a box with this size. */ box: point.optional() })
export type Note = z.infer<typeof note>

const line = z.array(point).min(2)
const pair = z.tuple([point, point])

const sheet = z.strictObject({
  name,
  /** A size such as A4, or the width and height. */
  paper: z.union([name, point]).optional(),
  title: z.record(name, z.string()).optional(),
  parts: z.array(placedPart).default([]),
  wires: z.array(line).default([]),
  /** Where wires that cross or meet are connected. */
  dots: z.array(point).default([]),
  /** Pins that are left open on purpose. */
  unused: z.array(point).default([]),
  labels: z.array(label).default([]),
  buses: z.array(line).default([]),
  /** The short slanted wires that leave a bus. */
  taps: z.array(pair).default([]),
  blocks: z.array(block).default([]),
  notes: z.array(note).default([]),
  drawings: z.array(drawing).default([])
})
export type Sheet = z.infer<typeof sheet>

const keptPart = z.strictObject({ name, version: z.number().int().positive(), value: partValue })
export type KeptPart = z.infer<typeof keptPart>

const design = z.strictObject({
  format: z.literal(1),
  name,
  library: z.strictObject({ part: z.record(entryId, keptPart).default({}) }).default({ part: {} }),
  /** Names for groups of wires, such as USB for D+ and D-. */
  busGroups: z.record(name, z.array(name)).default({}),
  /** Rules of the wiring check that count more, less or not at all here. */
  check: z.partialRecord(z.enum(RULE_IDS), z.enum(['error', 'warning', 'off'])).optional(),
  sheets: z.record(entryId, sheet)
})
export type CircuitDesign = z.infer<typeof design>

export const emptySheet = (sheetName: string): Sheet => sheet.parse({ name: sheetName })
export const emptyDesign = (designName: string): CircuitDesign => ({ format: 1, name: designName, library: { part: {} }, busGroups: {}, sheets: { [MAIN]: emptySheet('Main') } })

/** What the format can't say: names that point to nothing, and sheets that contain themselves. */
function problemOf({ library, sheets }: CircuitDesign): string | null {
  if (sheets[MAIN] == null) return `It has no sheet "${MAIN}".`
  for (const [sheetId, { name: sheetName, parts, blocks }] of Object.entries(sheets)) {
    const ids = [...parts, ...blocks].map((item) => item.id)
    const twice = new Set(ids).size !== ids.length ? ids.find((item, i) => ids.indexOf(item) !== i) : undefined
    if (twice != null) return `Two things on "${sheetName}" have the id "${twice}".`
    const part = parts.find((p) => library.part[p.part] == null)
    if (part != null) return `"${part.ref ?? part.id}" on "${sheetName}" is a "${part.part}", which isn't in the file.`
    const lost = blocks.find((b) => sheets[b.sheet] == null)
    if (lost != null) return `The block "${lost.name}" on "${sheetName}" shows the sheet "${lost.sheet}", which isn't in the file.`
    if (contains(sheets, sheetId, sheetId)) return `The sheet "${sheetName}" contains itself.`
  }
  return null
}

/** Whether a sheet shows another one, itself or through its blocks. */
export function contains(sheets: CircuitDesign['sheets'], outer: string, inner: string, seen = new Set<string>()): boolean {
  if (seen.has(outer)) return false
  seen.add(outer)
  return (sheets[outer]?.blocks ?? []).some((b) => b.sheet === inner || contains(sheets, b.sheet, inner, seen))
}

/** Reads the text of a file. Throws what is wrong with it. */
export const readDesign = (text: string): CircuitDesign => checkedDesign(parse(text, { maxAliasCount: 0 }))

/** The content of a file, checked. Throws what is wrong with it. */
export function checkedDesign(content: unknown): CircuitDesign {
  const format = (content as { format?: unknown } | null)?.format
  if (typeof format === 'number' && format > 1) throw new Error('This file was made by a newer version of Shopfloor.')
  const read = design.safeParse(content)
  if (!read.success) throw new Error(`"${read.error.issues[0].path.join('.') || 'file'}": ${read.error.issues[0].message}`)
  const problem = problemOf(read.data)
  if (problem != null) throw new Error(problem)
  return read.data
}

const isEmpty = (value: unknown): boolean => value == null || (typeof value === 'object' && Object.keys(value).length === 0)
const byKey = <T>(record: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))

/** The text of a file. The same design always gives the same text, so that Git shows only real changes. */
export function designText({ format, name: designName, library, busGroups, check, sheets }: CircuitDesign): string {
  const short = <T extends object>(value: T): Partial<T> => Object.fromEntries(Object.entries(value).filter(([, v]) => !isEmpty(v))) as Partial<T>
  return yamlText(
    short({
      format,
      name: designName,
      sheets: Object.fromEntries(Object.entries(sheets).map(([key, value]) => [key, short(value)])),
      busGroups: byKey(busGroups),
      ...(check != null ? { check: byKey(check) } : {}),
      library: short({ part: byKey(library.part) })
    }),
    { lines: ['dots', 'unused', 'texts', 'uses'] }
  )
}

// ---------------------------------------------------------------------------
// Looking things up in a design
// ---------------------------------------------------------------------------

/** One use of a sheet: the blocks that lead to it from the main sheet. Empty for the main sheet itself. */
export interface SheetUse {
  path: string
  sheet: string
  /** The names of those blocks. */
  names: string[]
}

export function sheetUses({ sheets }: CircuitDesign): SheetUse[] {
  const uses: SheetUse[] = [{ path: '', sheet: MAIN, names: [] }]
  // Grows while it goes
  for (const use of uses) {
    for (const b of sheets[use.sheet].blocks) uses.push({ path: use.path === '' ? b.id : `${use.path}/${b.id}`, sheet: b.sheet, names: [...use.names, b.name] })
    if (uses.length > 10_000) throw new Error('This design shows more than 10,000 sheets.')
  }
  return uses
}

export const withSheet = (design: CircuitDesign, sheetId: string, change: (sheet: Sheet) => Sheet): CircuitDesign => ({ ...design, sheets: { ...design.sheets, [sheetId]: change(design.sheets[sheetId]) } })

const symbols = new WeakMap<PartValue, PartSymbol>()
export function symbolOf(part: PartValue): PartSymbol {
  if (part.symbol != null) return part.symbol
  const known = symbols.get(part) ?? boxSymbol(part.pins)
  symbols.set(part, known)
  return known
}

export const refAt = (part: PlacedPart, path: string): string | undefined => part.uses?.[path]?.ref ?? part.ref
export const unitAt = (part: PlacedPart, path: string): number => part.uses?.[path]?.unit ?? part.unit ?? 1

/** Whether a piece of a symbol belongs to this unit, drawn in this style. */
export const isShown = (piece: { unit?: number; style?: number }, unit: number, style = 1): boolean =>
  (piece.unit == null || piece.unit === unit) && (piece.style == null || piece.style === style)

export interface PlacedPin {
  pin: PartPin
  drawn: SymbolPin
  /** On the sheet. */
  at: Point
}

/** The pins of a part on its sheet, with the roles that they have there. */
export function pinsOf(part: PlacedPart, value: PartValue, unit = part.unit ?? 1): PlacedPin[] {
  const byNumber = new Map(value.pins.map((p) => [p.number, p]))
  return symbolOf(value).pins.flatMap((drawn) => {
    const pin = byNumber.get(drawn.pin)
    if (pin == null || !isShown(drawn, unit, part.style)) return []
    const role = pin.roles?.find((r) => r.name === part.roles?.[pin.number])
    return [{ pin: role != null ? { ...pin, ...role } : pin, drawn, at: placed(drawn.at, part) }]
  })
}
