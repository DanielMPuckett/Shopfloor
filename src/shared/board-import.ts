import type { FieldKind } from './board'

/** What a column of a table becomes. `field:` names a field of the board, `new:` the kind of one to add. */
export type ColumnTarget = 'skip' | 'title' | 'description' | 'stage' | 'id' | 'doneWhen' | `field:${string}` | `new:${FieldKind}`

export const TABLE_TARGETS: ReadonlyArray<{ id: ColumnTarget; label: string }> = [
  { id: 'skip', label: 'Leave out' },
  { id: 'title', label: 'Title' },
  { id: 'description', label: 'Description' },
  { id: 'stage', label: 'Stage' },
  { id: 'doneWhen', label: 'Done when' },
  { id: 'id', label: 'Its number or key' }
]

export interface ImportColumn {
  name: string
  example: string
  target: ColumnTarget
}

/** What the person decides. What is left out keeps what was suggested. */
export interface ImportChoices {
  /** By the name of the column. */
  columns?: Record<string, ColumnTarget>
  /** By the name in the file: the id of a stage, or null for a new one with that name. */
  stages?: Record<string, string | null>
}

export interface BoardImport {
  file: string
  from: 'Trello' | 'CSV'
  /** Only of a table. */
  columns?: ImportColumn[]
  stages: Array<{ name: string; count: number; to: string | null }>
  /** The fields that the board doesn't have yet. */
  newFields: string[]
  /** The first ones. */
  tasks: Array<{ title: string; stage: string; about: string; isKnown: boolean }>
  total: number
  /** How many were imported before. They stay as they are. */
  known: number
  /** What is in the file and doesn't come along. */
  leftOut: string[]
}

export interface ImportResult {
  added: number
  /** What could not be brought along after all. */
  problems: string[]
}
