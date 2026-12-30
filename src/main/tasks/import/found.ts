import type { FieldKind, LinkKind } from '../../../shared/board'
import type { ColumnTarget, ImportChoices } from '../../../shared/board-import'
import type { DoneWhen } from '../../../shared/ipc-types'

/** What each kind of file is turned into first, so that only one place adds tasks. */
export interface FoundTask {
  /** The same each time the same file, or a newer export of it, is read. */
  key: string
  title: string
  description: string
  stage: string
  doneWhen: DoneWhen[]
  /** By the name of the field, in the words of the file. */
  fields: Record<string, string[]>
  comments: string[]
  /** To other tasks, by their key. */
  links: Array<{ key: string; kind: LinkKind }>
}

export interface Found {
  from: 'Trello' | 'Jira' | 'CSV'
  /** Which keys belong together. */
  source: string
  columns?: Array<{ name: string; example: string; target: ColumnTarget }>
  /** In the order of the file, also those without a task. */
  stages: string[]
  fields: Array<{ name: string; kind: FieldKind }>
  tasks: FoundTask[]
  leftOut: string[]
}

export type ReadFile = (text: string, choices: ImportChoices, board: { fields: ReadonlyArray<{ id: string; name: string; kind: FieldKind }> }) => Found

export const LARGEST_FILE = 100 * 1024 * 1024
export const countOf = (n: number, one: string, many = `${one}s`): string => (n === 1 ? `1 ${one}` : `${n} ${many}`)
