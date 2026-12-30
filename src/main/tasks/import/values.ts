import type { FieldKind, FieldValue } from '../../../shared/board'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** Whether the dates of a column have the day first. Without a day above 12 nobody can tell. */
export const isDayFirst = (values: readonly string[]): boolean => values.some((v) => Number(/^(\d{1,2})[/.-]\d{1,2}[/.-]\d{2,4}\b/.exec(v.trim())?.[1] ?? 0) > 12 || /^\d{1,2}\.\d{1,2}\.\d{2,4}\b/.test(v.trim()))

/** A day such as 2026-12-31 from the ways that other programs write one, or null. */
export function readDay(text: string, dayFirst = false): string | null {
  const t = text.trim()
  let parts: [year: number, month: number, day: number] | null = null
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/.exec(t)
  if (m != null) parts = [Number(m[1]), Number(m[2]), Number(m[3])]
  m = /^(\d{1,2})[/ -]([a-z]{3})[a-z]*[/ -](\d{2,4})(?!\d)/i.exec(t)
  if (m != null) parts = [Number(m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1])]
  m = /^([a-z]{3})[a-z]* (\d{1,2}),? (\d{4})/i.exec(t)
  if (m != null) parts = [Number(m[3]), MONTHS.indexOf(m[1].toLowerCase()) + 1, Number(m[2])]
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?!\d)/.exec(t)
  if (m != null) parts = dayFirst ? [Number(m[3]), Number(m[2]), Number(m[1])] : [Number(m[3]), Number(m[1]), Number(m[2])]
  if (parts == null) return null
  const [y, month, day] = parts
  const year = y < 100 ? 2000 + y : y
  const at = new Date(Date.UTC(year, month - 1, day))
  return at.getUTCMonth() === month - 1 && at.getUTCDate() === day ? at.toISOString().slice(0, 10) : null
}

export function readNumber(text: string): number | null {
  const t = text.trim().replace(/\s/g, '')
  // 1,234.5 and 1.234,5 are the same number in two countries
  const plain = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? t.replaceAll(',', '') : /^-?\d{1,3}(\.\d{3})+,\d+$/.test(t) ? t.replaceAll('.', '').replace(',', '.') : t.replace(',', '.')
  return /^-?\d+(\.\d+)?$/.test(plain) ? Number(plain) : null
}

/** Options are written with commas between them on the board, so one can't have a comma inside. */
export const asOption = (text: string): string => text.replace(/\s*,\s*/g, ' ').trim()

/** The words of a file as the value of a field, or null when they aren't one. */
export function asValue(kind: FieldKind, words: readonly string[], dayFirst: boolean): FieldValue | null {
  const given = words.map((w) => w.trim()).filter(Boolean)
  if (given.length === 0) return null
  switch (kind) {
    case 'text': return given.join(', ')
    case 'number': return readNumber(given[0])
    case 'date': return readDay(given[0], dayFirst)
    case 'choice': return asOption(given[0])
    case 'labels': return [...new Set(given.map(asOption))]
  }
}
