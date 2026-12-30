import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { expect, it } from 'vitest'
import { checkWiring, type Problem } from '../../check'
import { sheetUses } from '../../design'
import { CHECK_RULES } from '../../rules'
import { readKicad } from '../read'

/** One finding of `kicad-cli sch erc` of KiCad 10, without those about libraries. */
interface Theirs {
  sheet: string
  rule: string
  severity: string
  at: Array<[number, number]>
}

/** What only one of the two finds. A finding is the same when its rule and severity are, and it is in one place. */
function differences(folder: string, name: string): { onlyTheirs: string[]; onlyOurs: string[] } {
  const { design } = readKicad(`${name}.kicad_sch`, (path) => (existsSync(join(__dirname, folder, path)) ? readFileSync(join(__dirname, folder, path), 'utf8') : null))
  const theirs = JSON.parse(readFileSync(join(__dirname, folder, 'erc.json'), 'utf8')) as Theirs[]
  const names = new Map(sheetUses(design).map((use) => [use.path, `/${use.names.map((n) => `${n}/`).join('')}`]))
  const left: Array<Problem | null> = checkWiring(design)
  const onlyTheirs = theirs.filter((t) => {
    const matches = (p: Problem | null, near: Problem['at']): boolean =>
      p != null && CHECK_RULES[p.rule].kicad === t.rule && p.severity === t.severity && names.get(p.path) === t.sheet && near.some(([x, y]) => t.at.some(([a, b]) => Math.abs(a - x) < 0.001 && Math.abs(b - y) < 0.001))
    const first = left.findIndex((p) => matches(p, p?.at.slice(0, 1) ?? []))
    const found = first >= 0 ? first : left.findIndex((p) => matches(p, p?.at ?? []))
    if (found >= 0) left[found] = null
    return found < 0
  })
  return { onlyTheirs: onlyTheirs.map((t) => `${t.rule} ${t.at[0].join()}`), onlyOurs: left.flatMap((p) => (p == null ? [] : `${p.rule} ${p.at[0].join()}`)) }
}

it('finds what KiCad finds in a project', () => {
  // Shopfloor has no net classes, and the import says so
  expect(differences('sensor-node', 'sensor-node')).toEqual({ onlyTheirs: ['undefined_netclass 162.56,91.44'], onlyOurs: [] })
})

it('finds what KiCad finds in a sheet with every mistake', () => {
  const { onlyTheirs, onlyOurs } = differences('mistakes', 'mistakes')
  // KiCad says it three times when a part isn't complete. Shopfloor says it once.
  expect(onlyTheirs.map((t) => t.split(' ')[0]).sort()).toEqual(['missing_input_pin', 'missing_power_pin', 'missing_unit'])
  // KiCad says it once for two labels, and looks at the numbers of parts elsewhere
  expect(onlyOurs.map((t) => t.split(' ')[0]).sort()).toEqual(['loose-label', 'missing-unit', 'no-ref', 'same-ref'])
})
