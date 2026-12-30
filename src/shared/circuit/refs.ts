import { sheetUses, type CircuitDesign, type PlacedPart, type Sheet } from './design'

// ---------------------------------------------------------------------------
// The labels of parts, such as R1. Where a sheet is used more than once, a part
// on it stands for several real ones, and has a label for each.
// ---------------------------------------------------------------------------

/** An id that nothing on the sheet has. Random, so that two people who add something rarely pick the same one. */
export function freeId(taken: Set<string>): string {
  for (;;) {
    const id = Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0')
    // YAML would read these as numbers
    if (taken.has(id) || /^\d+(e\d+)?$/.test(id)) continue
    taken.add(id)
    return id
  }
}
export const idsOn = (sheet: Sheet): Set<string> => new Set([...sheet.parts, ...sheet.blocks].map((item) => item.id))

export const letters = (ref: string): string => ref.replace(/[\d?]+$/, '')

export const refsOf = ({ sheets }: CircuitDesign): Set<string> => new Set(Object.values(sheets).flatMap((sheet) => sheet.parts.flatMap((p) => [p.ref ?? '', ...Object.values(p.uses ?? {}).map((u) => u.ref)])))

export function nextRef(prefix: string, taken: Set<string>): string {
  let n = 1
  while (taken.has(`${prefix}${n}`)) n++
  taken.add(`${prefix}${n}`)
  return `${prefix}${n}`
}

/** The labels of a new part, one for each use of its sheet. */
export function labelsFor(design: CircuitDesign, sheetId: string, prefix: string, taken: Set<string>): Pick<PlacedPart, 'ref' | 'uses'> {
  const uses = sheetUses(design).filter((use) => use.sheet === sheetId)
  if (uses.length <= 1) return { ref: nextRef(prefix, taken) }
  return { uses: Object.fromEntries(uses.map(({ path }) => [path, { ref: nextRef(prefix, taken) }])) }
}

/** Gives the parts a label for each use of their sheet, after blocks came or went. Labels that are there stay. */
export function labelUses(design: CircuitDesign): CircuitDesign {
  const paths = new Map<string, string[]>()
  for (const { sheet, path } of sheetUses(design)) paths.set(sheet, [...(paths.get(sheet) ?? []), path])
  const taken = refsOf(design)
  /** The units of one part stay together. */
  const given = new Map<string, string>()
  const label = (part: PlacedPart, here: string[]): PlacedPart => {
    if (part.ref == null && part.uses == null) return part
    const { ref, uses = {}, ...rest } = part
    if (here.length <= 1) {
      if (part.uses == null) return part
      const one = uses[here[0]] ?? Object.values(uses)[0]
      return { ...rest, ref: one?.ref ?? ref, ...(one?.unit != null ? { unit: one.unit } : {}) }
    }
    if (part.uses != null && here.every((path) => uses[path] != null) && Object.keys(uses).length === here.length) return part
    const like = ref ?? Object.values(uses)[0]?.ref ?? 'U1'
    const next = here.map((path, i) => {
      if (uses[path] != null) return [path, uses[path]] as const
      if (part.uses == null && i === 0) return [path, { ref: like }] as const
      const key = `${path} ${like}`
      const free = given.get(key) ?? nextRef(letters(like) || 'U', taken)
      given.set(key, free)
      return [path, { ref: free }] as const
    })
    return { ...rest, uses: Object.fromEntries(next) }
  }
  return { ...design, sheets: Object.fromEntries(Object.entries(design.sheets).map(([id, sheet]) => {
    const parts = sheet.parts.map((part) => label(part, paths.get(id) ?? []))
    return [id, parts.some((part, i) => part !== sheet.parts[i]) ? { ...sheet, parts } : sheet]
  })) }
}
