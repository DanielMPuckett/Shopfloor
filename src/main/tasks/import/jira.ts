import type { FieldKind } from '../../../shared/board'
import type { ColumnTarget } from '../../../shared/board-import'
import type { TableColumn, TableKind } from './table'
import { isDayFirst, readDay, readNumber } from './values'

// ---------------------------------------------------------------------------
// The table that Jira makes with Export, Export CSV (all fields). It repeats a
// column for each value, such as one for each comment.
// ---------------------------------------------------------------------------

const KNOWN: Record<string, ColumnTarget> = {
  'summary': 'title',
  'issue key': 'id',
  'description': 'description',
  'status': 'stage',
  'issue type': 'field:type',
  'comment': 'comment',
  'comments': 'comment',
  'parent': 'parent',
  'parent id': 'parent',
  'parent key': 'parent',
  'custom field (epic link)': 'parent',
  'priority': 'new:choice',
  'assignee': 'new:choice',
  'reporter': 'new:choice',
  'labels': 'new:labels',
  'component/s': 'new:labels',
  'components': 'new:labels',
  'fix version/s': 'new:labels',
  'fix versions': 'new:labels',
  'sprint': 'new:labels',
  'due date': 'new:date'
}
/** Numbers that only Jira needs: where a task is in its list, and what development tools reported. */
const INTERNAL = /^custom field \((rank|development|issue color|vulnerability|\[chart\].*)\)$/i
const LINK = /^(inward|outward) issue link \((.+)\)$/i
/** More different words than this are text, not a list to choose from. */
const MOST_OPTIONS = 12

const isJira = (columns: readonly TableColumn[]): boolean => ['summary', 'issue key'].every((name) => columns.some((c) => c.name.toLowerCase() === name))

function kindOf(values: readonly string[][]): FieldKind {
  const all = values.flat()
  if (values.some((v) => v.length > 1)) return 'labels'
  if (all.every((v) => readNumber(v) != null)) return 'number'
  const dayFirst = isDayFirst(all)
  if (all.every((v) => readDay(v, dayFirst) != null)) return 'date'
  const different = new Set(all).size
  return different <= MOST_OPTIONS && different < all.length && all.every((v) => v.length <= 40) ? 'choice' : 'text'
}

function target({ name, values }: TableColumn): ColumnTarget {
  const low = name.toLowerCase()
  const known = KNOWN[low]
  if (known != null) return known
  const [, way, kind] = LINK.exec(name) ?? []
  if (kind != null) return /^block/i.test(kind) ? (way.toLowerCase() === 'inward' ? 'link:blocked-by' : 'link:blocks') : 'link:relates'
  const given = values.filter((v) => v.length > 0)
  return low.startsWith('custom field (') && !INTERNAL.test(low) && given.length > 0 ? `new:${kindOf(given)}` : 'skip'
}

/** "12/Jan/26 3:04 PM;5f1c…;Text" as people read it. The person is only a number there. */
function readComment(text: string): string {
  const [, date, who, words] = /^([^;\n]{6,30});([^;\n]*);([\s\S]*)$/.exec(text) ?? []
  if (words == null || readDay(date) == null) return text
  const isName = who !== '' && !/^[\w:.-]*\d[\w:.-]*$/.test(who)
  return `${isName ? `${who}, ` : ''}${readDay(date) ?? date}: ${words}`
}

export const JIRA: TableKind = {
  from: 'Jira',
  isIt: isJira,
  source: () => 'jira',
  guess: (columns, fields) => new Map(columns.map((column) => {
    const guessed = target(column)
    const field = guessed.startsWith('new:') ? fields.find((f) => f.name.toLowerCase() === JIRA.nameOf(column.name).toLowerCase()) : undefined
    return [column.name, field != null ? `field:${field.id}` as const : guessed]
  })),
  nameOf: (column) => /^custom field \((.+)\)$/i.exec(column)?.[1] ?? column,
  readComment,
  about: (columns, targets) => {
    const changed = columns.flatMap(({ name, values }) => {
      const kind = LINK.exec(name)?.[2]
      return kind != null && !/^relate/i.test(kind) && targets.get(name) === 'link:relates' && values.some((v) => v.length > 0) ? [kind] : []
    })
    return changed.length > 0 ? [`What kind of link it is, for ${[...new Set(changed)].join(', ')}. They become “Relates to”`] : []
  }
}
