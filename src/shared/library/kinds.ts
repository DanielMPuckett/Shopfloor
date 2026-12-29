import type { z } from 'zod'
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
  problem: ({ pins }) => {
    if (pins.length === 0) return 'It needs at least one pin.'
    const twice = pins.find((pin, i) => pins.findIndex((p) => p.number === pin.number) !== i)
    return twice != null ? `Two pins have the number ${twice.number}.` : null
  },
  builtIn: BUILT_IN_PARTS,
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
}

/** The copy of an entry that a design keeps, so that the design never changes by itself. */
export type KeptEntry = Pick<LibraryEntry, 'kind' | 'id' | 'name' | 'version' | 'value'>

/** Why an entry can't be saved, or nothing when it can. */
export function entryProblem(kindId: string, { name, value }: Pick<LibraryEntry, 'name' | 'value'>): string | null {
  const kind = libraryKind(kindId)
  if (name.trim() === '') return 'It needs a name.'
  const checked = kind.schema.safeParse(value)
  if (checked.success) return kind.problem?.(checked.data) ?? null
  const [issue] = checked.error.issues
  return `${issue.path.length > 0 ? `"${issue.path.join('.')}": ` : ''}${issue.message}`
}
