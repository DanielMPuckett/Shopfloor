import type { DiffSide } from '@shared/ipc-types'

export interface PatchLine {
  type: 'add' | 'remove' | 'same'
  /** The line's number before and after the change. */
  before: number | null
  after: number | null
  text: string
}

export interface Hunk {
  header: string
  lines: PatchLine[]
}

/** Splits GitHub's patch of one file into its lines with their numbers. */
export function readPatch(patch: string): Hunk[] {
  const hunks: Hunk[] = []
  let before = 0
  let after = 0
  for (const row of patch.split('\n')) {
    const start = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row)
    if (start != null) {
      before = Number(start[1])
      after = Number(start[2])
      hunks.push({ header: row, lines: [] })
      continue
    }
    const lines = hunks.at(-1)?.lines
    const text = row.slice(1)
    if (row.startsWith('+')) lines?.push({ type: 'add', before: null, after: after++, text })
    else if (row.startsWith('-')) lines?.push({ type: 'remove', before: before++, after: null, text })
    else if (row.startsWith(' ')) lines?.push({ type: 'same', before: before++, after: after++, text })
    // Anything else is "\ No newline at end of file"
  }
  return hunks
}

/** How GitHub names a line: a removed one by its old number, every other one by its new number. */
export function placeOf(line: PatchLine): { line: number; side: DiffSide } {
  return line.after != null ? { line: line.after, side: 'RIGHT' } : { line: line.before ?? 0, side: 'LEFT' }
}

/** GitHub names an unchanged line on either side, so both are looked at. */
export function isAt(line: PatchLine, place: { line: number | null; side: DiffSide }): boolean {
  return place.line != null && (place.side === 'LEFT' ? line.before : line.after) === place.line
}
