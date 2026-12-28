const MAX_TITLE_LENGTH = 80

/** A task's title from its description: the first line, cut at a word when it is long. */
export function titleFromDescription(description: string): string {
  const firstLine = description.trim().split(/\r?\n/, 1)[0].trim()
  if (firstLine.length <= MAX_TITLE_LENGTH) return firstLine

  const cut = firstLine.slice(0, MAX_TITLE_LENGTH - 1)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}
