/** Files made by older versions have a `gates` section that nothing ever read. */
export function gatesLine(text: string): number | null {
  const index = text.split('\n').findIndex((line) => /^gates\s*:/.test(line))
  return index === -1 ? null : index + 1
}
