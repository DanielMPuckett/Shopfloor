// M2-10: a small, dependency-free line-based diff for the library editor's
// writing-assistant panel — see `src/stories/LibraryItemEditor.stories.tsx`
// decision 3 ("diff is line-based and plain... there's nothing finer-grained
// to present" for freeform prose). No diff library is currently a dependency
// of this app, so this is a plain LCS-based line diff rather than reaching
// for a new one for a short-text use case.
export type DiffLine = { type: 'same' | 'add' | 'remove'; text: string }

/**
 * Computes a line-based diff of `oldText` -> `newText` via the standard
 * LCS (longest common subsequence) backtrack. Fine for library-item-sized
 * prose (skills/prompts/personas are typically a few dozen lines at most);
 * not intended for large documents.
 */
export function computeLineDiff(oldText: string, newText: string): DiffLine[] {
  const oldLines = oldText.split('\n')
  const newLines = newText.split('\n')
  const n = oldLines.length
  const m = newLines.length

  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] =
        oldLines[i] === newLines[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }

  const result: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (oldLines[i] === newLines[j]) {
      result.push({ type: 'same', text: oldLines[i] })
      i++
      j++
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      result.push({ type: 'remove', text: oldLines[i] })
      i++
    } else {
      result.push({ type: 'add', text: newLines[j] })
      j++
    }
  }
  while (i < n) {
    result.push({ type: 'remove', text: oldLines[i] })
    i++
  }
  while (j < m) {
    result.push({ type: 'add', text: newLines[j] })
    j++
  }
  return result
}
