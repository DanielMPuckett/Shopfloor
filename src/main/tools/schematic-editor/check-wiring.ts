import { relative, resolve, sep } from 'path'
import { checkWiring, type Problem } from '../../../shared/circuit/check'
import { sheetUses } from '../../../shared/circuit/design'
import { circuitItem } from '../../../shared/circuit/nets'
import { CHECK_RULES } from '../../../shared/circuit/rules'
import type { FindingItem } from '../../../shared/item-types'
import type { PortItem } from '../../../shared/pipeline-types'
import type { ToolMeasure } from '../../../shared/tools'
import type { RunToolAction } from '../actions'
import { filesOf, openDesign } from './received'

/** More than this helps nobody, and the numbers say how many there are. */
const MOST = 50

const counted = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`

export const checkWiringAction: RunToolAction = async (input) => {
  const { cwd, options } = input
  const files = await filesOf(input)
  const found: Array<{ file: string; place: string; problem: Problem }> = []
  const items: PortItem[] = []
  const off = new Set<string>()
  for (const name of files) {
    const design = openDesign(name, cwd)
    const file = relative(cwd, resolve(cwd, name)).split(sep).join('/')
    const sheets = new Map(sheetUses(design).map(({ path, sheet, names }) => [path, names.length > 0 ? names.join(' / ') : design.sheets[sheet].name]))
    for (const problem of checkWiring(design)) {
      const [x, y] = problem.at[0]
      found.push({ file, place: `${files.length > 1 ? `${file}, ` : ''}${sheets.get(problem.path) ?? ''} at ${x}, ${y}`, problem })
    }
    for (const [rule, value] of Object.entries(design.check ?? {})) if (value === 'off') off.add(CHECK_RULES[rule as keyof typeof CHECK_RULES].name)
    items.push({ type: 'circuit', value: circuitItem(design, { path: file }) })
  }
  const errors = found.filter(({ problem }) => problem.severity === 'error')
  const warnings = found.filter(({ problem }) => problem.severity === 'warning')
  const passed = errors.length === 0 && (options['strict'] !== true || warnings.length === 0)
  const shown = [...errors, ...warnings].slice(0, MOST)
  const measures: ToolMeasure[] = [
    { name: 'Errors', value: errors.length, ok: errors.length === 0 },
    { name: 'Warnings', value: warnings.length, ...(options['strict'] === true ? { ok: warnings.length === 0 } : {}) },
    ...shown.map(({ place, problem }): ToolMeasure => ({ name: `${CHECK_RULES[problem.rule].name}, ${place}`, value: problem.text, ...(problem.severity === 'error' || options['strict'] === true ? { ok: false } : {}) })),
    ...(found.length > MOST ? [{ name: 'Not listed', value: found.length - MOST }] : []),
    ...[...off].map((name) => ({ name: 'Turned off in the file', value: name }))
  ]
  // Everything that keeps it from passing, for the step that repairs it
  const findings = (options['strict'] === true ? [...errors, ...warnings] : errors).slice(0, MOST).map(({ file, place, problem }): PortItem => ({
    type: 'finding',
    value: { title: CHECK_RULES[problem.rule].name, severity: problem.severity === 'error' ? 'high' : 'medium', place: { file }, details: `${problem.text} (${place})`, rule: problem.rule } satisfies FindingItem
  }))
  const summary = found.length === 0 ? `No problems in the wiring of ${files.length === 1 ? files[0] : counted(files.length, 'schematic')}` : `${[...(errors.length > 0 ? [counted(errors.length, 'error')] : []), ...(warnings.length > 0 ? [counted(warnings.length, 'warning')] : [])].join(' and ')} in the wiring`
  return { passed, summary, measures, items: [...items, ...findings] }
}
