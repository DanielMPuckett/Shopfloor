import { existsSync, readFileSync, realpathSync } from 'fs'
import { relative, resolve, sep } from 'path'
import { checkWiring, type Problem } from '../../../shared/circuit/check'
import { CIRCUIT_FILE, readDesign, sheetUses, type CircuitDesign } from '../../../shared/circuit/design'
import { circuitItem } from '../../../shared/circuit/nets'
import { CHECK_RULES } from '../../../shared/circuit/rules'
import type { CircuitItem, FindingItem } from '../../../shared/item-types'
import type { PortItem } from '../../../shared/pipeline-types'
import type { ToolMeasure } from '../../../shared/tools'
import { ToolInputError, type RunToolAction } from '../actions'
import { listSchematics } from './files'
import { isInside, openKicad } from './import-kicad'

/** More than this helps nobody, and the numbers say how many there are. */
const MOST = 50

/** The schematics it was asked for: the option, or what it received, or else all of the project. */
async function filesOf({ options, items, cwd }: Parameters<RunToolAction>[0]): Promise<string[]> {
  const asked = options['file']
  if (asked != null) return [String(asked)]
  const received = items.filter((item) => item.type === 'circuit').map((item) => item.value as CircuitItem)
  if (received.length > 0) {
    const files = received.flatMap((circuit) => circuit.file?.path ?? [])
    if (files.length < received.length) throw new ToolInputError('It received a circuit without a drawing, so there is nothing to check.')
    return [...new Set(files)]
  }
  const all = (await listSchematics(cwd)).map(({ file }) => file)
  if (all.length === 0) throw new ToolInputError('There is no schematic in this project.')
  return all
}

function open(file: string, cwd: string): CircuitDesign {
  const path = resolve(cwd, file)
  if (!existsSync(path)) throw new ToolInputError(`There is no file ${file}.`)
  if (!isInside(realpathSync(cwd), realpathSync(path))) throw new ToolInputError('The schematic has to be in this project.')
  if (path.endsWith('.kicad_sch')) return openKicad(path, cwd).design
  if (!path.endsWith(CIRCUIT_FILE)) throw new ToolInputError(`${file} is not a schematic. Its name has to end in ${CIRCUIT_FILE} or .kicad_sch.`)
  try {
    return readDesign(readFileSync(path, 'utf8'))
  } catch (err) {
    throw new ToolInputError(`${file} can't be read. ${err instanceof Error ? err.message : String(err)}`)
  }
}

const counted = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`

export const checkWiringAction: RunToolAction = async (input) => {
  const { cwd, options } = input
  const files = await filesOf(input)
  const found: Array<{ file: string; place: string; problem: Problem }> = []
  const items: PortItem[] = []
  const off = new Set<string>()
  for (const name of files) {
    const design = open(name, cwd)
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
  const findings = errors.slice(0, MOST).map(({ file, place, problem }): PortItem => ({
    type: 'finding',
    value: { title: CHECK_RULES[problem.rule].name, severity: 'high', place: { file }, details: `${problem.text} (${place})`, rule: problem.rule } satisfies FindingItem
  }))
  const summary = found.length === 0 ? `No problems in the wiring of ${files.length === 1 ? files[0] : counted(files.length, 'schematic')}` : `${[...(errors.length > 0 ? [counted(errors.length, 'error')] : []), ...(warnings.length > 0 ? [counted(warnings.length, 'warning')] : [])].join(' and ')} in the wiring`
  return { passed, summary, measures, items: [...items, ...findings] }
}
