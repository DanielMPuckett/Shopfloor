import type { z } from 'zod'
import { readSymbolLibrary } from '../circuit/kicad/symbols'
import { partValue, type PartValue } from '../item-types'
import { BUILT_IN_PARTS } from './parts'

// ---------------------------------------------------------------------------
// What users can add to the tools: parts, and later shapes, rules and scripts.
// Every tool with a library adds its kind here and gets the same storage and
// rules (docs/adr/ADR-020-tool-libraries.md, src/main/library/tool-library.ts).
// ---------------------------------------------------------------------------

export interface LibraryKind<T = unknown> {
  id: string
  /** For one, and for several. */
  name: string
  plural: string
  /** The folder of its files in a library. */
  folder: string
  schema: z.ZodType<T>
  /** What a new one starts with. */
  empty: () => T
  /** What is wrong with the content that its format can't say. */
  problem?: (value: T) => string | null
  builtIn: readonly BuiltInEntry<T>[]
  /** The library of another program that can be taken in. */
  foreign?: { program: string; extension: string; read: (text: string) => Array<{ name: string; value: T; leftOut: string[] }> }
  /** How the names of the design files end that can use one. */
  usedIn: readonly string[]
}

export interface BuiltInEntry<T = unknown> {
  id: string
  name: string
  version: number
  value: T
}

const part: LibraryKind<PartValue> = {
  id: 'part',
  name: 'part',
  plural: 'parts',
  folder: 'parts',
  schema: partValue,
  empty: () => ({ prefix: 'U', pins: [] }),
  problem: ({ pins, symbol }) => {
    if (pins.length === 0) return 'It needs at least one pin.'
    const twice = pins.find((pin, i) => pins.findIndex((p) => p.number === pin.number) !== i)
    if (twice != null) return `Two pins have the number ${twice.number}.`
    if (symbol == null) return null
    const unknown = symbol.pins.find(({ pin }) => !pins.some((p) => p.number === pin))
    if (unknown != null) return `The symbol has a pin ${unknown.pin} that isn't in the list of pins.`
    const missing = pins.find((p) => !symbol.pins.some(({ pin }) => pin === p.number))
    return missing != null ? `Pin ${missing.number} isn't in the symbol.` : null
  },
  builtIn: BUILT_IN_PARTS,
  foreign: { program: 'KiCad', extension: 'kicad_sym', read: readSymbolLibrary },
  usedIn: ['.circuit.yaml']
}

export const LIBRARY_KINDS = { part } as const
export type LibraryKindId = keyof typeof LIBRARY_KINDS

export function libraryKind(id: string): LibraryKind {
  if (!Object.hasOwn(LIBRARY_KINDS, id)) throw new Error(`There is no library of "${id}".`)
  return LIBRARY_KINDS[id as LibraryKindId] as unknown as LibraryKind
}

/** Where an entry is: it came with Shopfloor, is in one project, or is the user's for all projects. */
export type LibraryPlace = 'built-in' | 'project' | 'user'

export interface LibraryEntry<T = unknown> {
  kind: string
  id: string
  name: string
  version: number
  value: T
  place: LibraryPlace
  /** Set on what an agent made, until a person has looked at it. No design can use it before that. */
  draft?: { madeBy: string }
}

/** Which entry is meant. */
export type EntryRef = Pick<LibraryEntry, 'kind' | 'id' | 'place'>
export type NewEntry = Pick<LibraryEntry, 'kind' | 'name' | 'value'>
/** What a file of another program has, for a person to choose from. */
export interface ForeignEntries {
  file: string
  entries: Array<NewEntry & { leftOut: string[] }>
}
/** Where an entry can be saved. */
export type OwnPlace = Exclude<LibraryPlace, 'built-in'>

/** The copy of an entry that a design keeps, so that the design never changes by itself. */
export type KeptEntry = Pick<LibraryEntry, 'kind' | 'id' | 'name' | 'version' | 'value'>

/** The copy for a design. Refuses a draft. */
export function keep({ kind, id, name, version, value, draft }: LibraryEntry): KeptEntry {
  if (draft != null) throw new Error(`"${name}" is a draft by ${draft.madeBy}. Look at it in the library before you use it.`)
  return { kind, id, name, version, value }
}

/** A design file that uses an entry, and the version it keeps. */
export interface LibraryUse {
  project: string
  /** From the project's folder. */
  file: string
  version: number
  /** Set when the design's copy differs from the entry in the library: the copy, as text. */
  differs?: string
}

export interface UsesFound {
  /** The entry as it is in the library, as text to compare a design's copy with. */
  text: string
  uses: LibraryUse[]
  /** Projects and files that couldn't be read, where it may be used too. */
  unread: Array<{ project: string; file?: string; problem: string }>
}

export interface LibraryContents {
  entries: LibraryEntry[]
  /** Files that can't be read, with the reason. */
  problems: Array<{ file: string; problem: string }>
}

/** Why an entry can't be saved, or nothing when it can. */
export function entryProblem(kindId: string, { name, value }: Pick<LibraryEntry, 'name' | 'value'>): string | null {
  const kind = libraryKind(kindId)
  if (name.trim() === '') return 'It needs a name.'
  const checked = kind.schema.safeParse(value)
  if (checked.success) return kind.problem?.(checked.data) ?? null
  const [issue] = checked.error.issues
  return `${issue.path.length > 0 ? `"${issue.path.join('.')}": ` : ''}${issue.message}`
}
