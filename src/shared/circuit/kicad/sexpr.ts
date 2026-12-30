// ---------------------------------------------------------------------------
// The text format of KiCad's files: (name "words" 12.7 (inner ...)).
// ---------------------------------------------------------------------------

export type Sx = string | Sx[]
/** A list that starts with its name. */
export type Named = [string, ...Sx[]]

const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t' }

/** Reads a file. Throws where it ends too early or has something behind its end. */
export function readSx(text: string): Named {
  const token = /\s*(?:([()])|"((?:[^"\\]|\\[\s\S])*)"|([^\s()"]+))/y
  const open: Sx[][] = []
  let root: Sx[] | null = null
  while (token.lastIndex < text.length) {
    const start = token.lastIndex
    const found = token.exec(text)
    if (found == null) {
      if (text.slice(start).trim() === '') break
      throw new Error('This file is damaged: a text in it has no end.')
    }
    const [, bracket, quoted, word] = found
    if (root != null) throw new Error('This file is damaged: something follows its end.')
    if (bracket === '(') {
      const list: Sx[] = []
      open.at(-1)?.push(list)
      open.push(list)
    } else if (bracket === ')') {
      const done = open.pop()
      if (done == null) throw new Error('This is not a KiCad file.')
      if (open.length === 0) root = done
    } else {
      const list = open.at(-1)
      if (list == null) throw new Error('This is not a KiCad file.')
      list.push(word ?? (quoted.includes('\\') ? quoted.replace(/\\([\s\S])/g, (_, c: string) => ESCAPES[c] ?? c) : quoted))
    }
  }
  if (root == null || typeof root[0] !== 'string') throw new Error(open.length > 0 ? 'This file is damaged: its end is missing.' : 'This is not a KiCad file.')
  return root as Named
}

export const isNamed = (value: Sx): value is Named => Array.isArray(value) && typeof value[0] === 'string'
export const all = (list: Sx[], name: string): Named[] => list.filter((item): item is Named => isNamed(item) && item[0] === name)
export const one = (list: Sx[], name: string): Named | undefined => list.find((item): item is Named => isNamed(item) && item[0] === name)
/** The first word in a list of this name: `(uuid "12")` gives 12. */
export const word = (list: Sx[], name: string): string | undefined => {
  const value = one(list, name)?.[1]
  return typeof value === 'string' ? value : undefined
}
/** Set as `hide`, `(hide)` or `(hide yes)`, depending on the version of KiCad. */
export const isSet = (list: Sx[], name: string): boolean => list.includes(name) || (one(list, name) != null && word(list, name) !== 'no')
