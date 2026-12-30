import { createHash } from 'crypto'
import { parse } from 'csv-parse/sync'
import type { FieldKind } from '../../../shared/board'
import type { ColumnTarget } from '../../../shared/board-import'
import { countOf, type Found, type FoundTask, type ReadFile } from './found'
import { JIRA } from './jira'

/** A column with everything in it. Some programs repeat a column for each value, and then these belong together. */
export interface TableColumn {
  name: string
  /** By row. */
  values: string[][]
}

/** What is particular about the tables of one program. */
export interface TableKind {
  from: Found['from']
  isIt: (columns: readonly TableColumn[]) => boolean
  source: (columns: readonly TableColumn[]) => string
  guess: (columns: readonly TableColumn[], fields: ReadonlyArray<{ id: string; name: string }>) => Map<string, ColumnTarget>
  /** What the field of a column is called. */
  nameOf: (column: string) => string
  readComment: (text: string) => string
  /** What gets lost, besides whole columns. */
  about: (columns: readonly TableColumn[], targets: ReadonlyMap<string, ColumnTarget>) => string[]
}

const GUESSES: ReadonlyArray<[RegExp, ColumnTarget]> = [
  [/^(title|name|summary|task|task name|subject|card name)$/i, 'title'],
  [/^(description|details|notes|body|card description)$/i, 'description'],
  [/^(status|state|stage|list|list name|column|section|section\/column)$/i, 'stage'],
  [/^(id|key|number|#|task id|card id|issue id|issue key)$/i, 'id'],
  [/^(checklist|checklists|acceptance criteria|done when|definition of done)$/i, 'doneWhen'],
  [/^(labels?|tags?)$/i, 'new:labels'],
  [/^(due|due date|deadline)$/i, 'new:date'],
  [/^(priority|assignee|owner|type|issue type)$/i, 'new:choice']
]

export function readRows(given: string): string[][] {
  // A file from Windows ends its lines in another way, also inside of a description
  const text = given.replace(/\r\n?/g, '\n')
  const first = text.slice(0, text.search(/\n|$/))
  // Whichever is in the first line most often. Excel uses ; in many countries
  const delimiter = [',', ';', '\t', '|'].reduce((best, d) => (first.split(d).length > first.split(best).length ? d : best))
  try {
    return parse(text, { bom: true, delimiter, relax_column_count: true, relax_quotes: true, skip_empty_lines: true })
  } catch (err) {
    throw new Error(`This table can’t be read. ${err instanceof Error ? err.message : ''}`.trim())
  }
}

export function columnsIn([header = [], ...rows]: string[][]): TableColumn[] {
  const columns = new Map<string, number[]>()
  header.forEach((name, i) => {
    const clean = name.trim() === '' ? `Column ${i + 1}` : name.trim()
    columns.set(clean, [...(columns.get(clean) ?? []), i])
  })
  return [...columns].map(([name, at]) => ({ name, values: rows.map((row) => at.flatMap((i) => (row[i]?.trim() ? [row[i].trim()] : []))) }))
}

const boardField = (name: string, fields: ReadonlyArray<{ id: string; name: string }>): ColumnTarget | undefined => {
  const field = fields.find((f) => f.name.toLowerCase() === name.toLowerCase())
  return field != null ? `field:${field.id}` : undefined
}

export function guess(columns: readonly TableColumn[], fields: ReadonlyArray<{ id: string; name: string }>): Map<string, ColumnTarget> {
  const taken = new Set<ColumnTarget>()
  const guessed = new Map(columns.map(({ name }) => {
    const target = GUESSES.find(([pattern]) => pattern.test(name))?.[1]
    const found = target == null || target.startsWith('new:') ? (boardField(name, fields) ?? target ?? 'skip') : target
    // There is only one title
    if (!found.startsWith('new:') && found !== 'skip' && taken.has(found)) return [name, 'skip'] as const
    taken.add(found)
    return [name, found] as const
  }))
  if (!taken.has('title') && columns.length > 0) guessed.set(columns[0].name, 'title')
  return guessed
}

/** "[x] Paint it" is ticked. Every line, or everything between semicolons, is one. */
const checks = (texts: readonly string[]): FoundTask['doneWhen'] =>
  texts.flatMap((t) => t.split(/\r?\n|;/)).flatMap((line) => {
    const [, box, text] = /^\s*(?:[-*]\s*)?(\[[ xX]?\])?\s*(.*?)\s*$/.exec(line) ?? []
    return text == null || text === '' ? [] : [{ text, ...(/x/i.test(box ?? '') ? { done: true } : {}) }]
  })

const PLAIN: TableKind = {
  from: 'CSV',
  isIt: () => true,
  // Another table with the same columns comes from the same place
  source: (columns) => `csv:${columns.map((c) => c.name).join(',')}`,
  guess,
  nameOf: (column) => column,
  readComment: (text) => text,
  about: () => []
}
const LINKS = { 'parent': 'relates', 'link:relates': 'relates', 'link:blocks': 'blocks', 'link:blocked-by': 'blocked-by' } as const

/** Any table with a line of names on top. */
export const readTable: ReadFile = (text, choices, board) => {
  const rows = readRows(text)
  const columns = columnsIn(rows)
  if (columns.length === 0 || rows.length < 2) throw new Error('This table has no rows.')
  const kind = JIRA.isIt(columns) ? JIRA : PLAIN
  const targets = kind.guess(columns, board.fields)
  for (const [name, target] of Object.entries(choices.columns ?? {})) if (targets.has(name)) targets.set(name, target)

  const of = (target: ColumnTarget): TableColumn[] => columns.filter((c) => targets.get(c.name) === target)
  const at = (target: ColumnTarget, row: number): string[] => of(target).flatMap((c) => c.values[row])
  const fields = columns.flatMap((column): Array<{ name: string; kind: FieldKind; column: TableColumn }> => {
    const target = targets.get(column.name) ?? 'skip'
    if (target.startsWith('new:')) return [{ name: kind.nameOf(column.name), kind: target.slice(4) as FieldKind, column }]
    const field = target.startsWith('field:') ? board.fields.find((f) => f.id === target.slice(6)) : undefined
    return field != null ? [{ name: field.name, kind: field.kind, column }] : []
  })

  // Jira names a parent by another number than the one that people see
  const inner = columns.find((c) => c.name.toLowerCase() === 'issue id')
  const keyOf = new Map((inner?.values ?? []).flatMap(([number], row) => (number != null && at('id', row)[0] != null ? [[number, at('id', row)[0]] as const] : [])))

  const seen = new Map<string, number>()
  const tasks = rows.slice(1).flatMap((_, row): FoundTask[] => {
    const title = at('title', row).join(' ')
    if (title === '') return []
    const description = at('description', row).join('\n\n')
    const [id] = at('id', row)
    // Without a number, a task is known by what it says. Two that say the same are still two
    const words = createHash('sha256').update(`${title}\n${description}`).digest('hex')
    const nth = seen.get(words) ?? 0
    seen.set(words, nth + 1)
    return [{
      key: id ?? `${words} ${nth}`,
      title: title.replace(/\s+/g, ' '),
      description,
      stage: at('stage', row)[0] ?? '',
      doneWhen: checks(at('doneWhen', row)),
      fields: Object.fromEntries(fields.map(({ name, kind, column }) => [name, kind === 'labels' ? column.values[row].flatMap((v) => v.split(/[,;]/)) : column.values[row]])),
      comments: at('comment', row).map(kind.readComment),
      links: Object.entries(LINKS).flatMap(([target, link]) => at(target as keyof typeof LINKS, row).flatMap((v) => v.split(/[,;]/)).map((v) => v.trim()).filter(Boolean).map((v) => ({ key: keyOf.get(v) ?? v, kind: link })))
    }]
  })
  const keys = new Set(tasks.map((t) => t.key))
  const lost = tasks.flatMap((t) => t.links.filter((l) => !keys.has(l.key)))
  const empty = rows.length - 1 - tasks.length
  const skipped = columns.filter((c) => targets.get(c.name) === 'skip' && c.values.some((v) => v.length > 0))
  return {
    from: kind.from,
    source: kind.source(columns),
    columns: columns.map(({ name, values }) => ({ name, example: (values.find((v) => v.length > 0) ?? []).join(', ').slice(0, 80), target: targets.get(name) ?? 'skip' })),
    stages: [...new Set(tasks.map((t) => t.stage).filter(Boolean))],
    fields: fields.map(({ name, kind }) => ({ name, kind })),
    tasks,
    leftOut: [
      ...(skipped.length > 0 ? [`The ${skipped.length === 1 ? 'column' : 'columns'} ${skipped.map((c) => c.name).join(', ')}`] : []),
      ...(empty > 0 ? [`${empty === 1 ? '1 row' : `${empty} rows`} without a title`] : []),
      ...kind.about(columns, targets),
      ...(lost.length > 0 ? [`${countOf(lost.length, 'link')} to tasks that are not in the file, such as ${lost[0].key}`] : [])
    ]
  } satisfies Found
}
