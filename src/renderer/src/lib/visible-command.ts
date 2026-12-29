/**
 * A command as text that hides nothing: characters that don't show, or that
 * change the order of the ones around them, become their code, and a long gap
 * says how long it is.
 */
export function visibleCommand(command: string): string {
  return command
    .replace(/ {4,}/g, (gap) => ` [${gap.length} spaces] `)
    .replace(/(?! )[\p{C}\p{Z}\u115f\u1160\u2800\u3164\uffa0\ufe00-\ufe0f]/gu, (c) => {
      const code = `[U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}]`
      return c === '\n' ? `${code}\n` : code
    })
}

/** The same for a file, whose lines and indents are normal. */
export function visibleFile(content: string): string {
  return content
    .split(/\r?\n/)
    .map((line) => {
      const indent = /^[ \t]*/.exec(line)?.[0] ?? ''
      return indent + visibleCommand(line.slice(indent.length))
    })
    .join('\n')
}
