import type { PartValue } from '../../item-types'
import { readSymbol } from './read'
import { all, isNamed, readSx, word, type Named } from './sexpr'

export interface KicadSymbol {
  name: string
  value: PartValue
  /** Kinds of things in it that have no place here. */
  leftOut: string[]
}

/** Every symbol in a library of KiCad, `*.kicad_sym`. Many of them only say how they differ from another one. */
export function readSymbolLibrary(text: string): KicadSymbol[] {
  const file = readSx(text)
  if (file[0] !== 'kicad_symbol_lib') throw new Error('This is not a symbol library of KiCad 6 or newer. Open an older one in a newer KiCad and save it, then import it again.')
  const symbols = new Map(all(file, 'symbol').map((s) => [String(s[1]), s]))

  const whole = (symbol: Named, below: string[] = []): Named => {
    const name = String(symbol[1])
    const base = word(symbol, 'extends')
    if (base == null) return symbol
    const found = symbols.get(base)
    if (found == null || below.includes(name)) throw new Error(`The symbol ${name} builds on ${base}, which isn't in this file.`)
    // Its own fields go before those of the other one
    const own = new Map(all(symbol, 'property').map((p) => [p[1], p]))
    const rest = whole(found, [...below, name]).slice(2).filter((item) => !(isNamed(item) && item[0] === 'property' && own.has(String(item[1]))))
    return ['symbol', name, ...own.values(), ...rest]
  }
  return [...symbols.values()]
    .map((symbol) => {
      const { kept, leftOut } = readSymbol(whole(symbol))
      const { fields: { 'KiCad symbol': _, ...fields } = {}, ...value } = kept.value
      return { name: kept.name, value: { ...value, ...(Object.keys(fields).length > 0 ? { fields } : {}) }, leftOut }
    })
    // Without a pin it is only a picture, such as a logo
    .filter(({ value }) => value.pins.length > 0)
}
