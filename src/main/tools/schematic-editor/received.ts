import { existsSync, readFileSync, realpathSync } from 'fs'
import { resolve } from 'path'
import { CIRCUIT_FILE, readDesign, type CircuitDesign } from '../../../shared/circuit/design'
import type { CircuitItem } from '../../../shared/item-types'
import type { RunToolAction } from '../actions'
import { ToolInputError } from '../input-error'
import { listSchematics } from './files'
import { isInside, openKicad } from './import-kicad'

/** The schematics it was asked for: the option, or what it received, or else all of the project. */
export async function filesOf({ options, items, cwd }: Parameters<RunToolAction>[0]): Promise<string[]> {
  const asked = options['file']
  if (asked != null) return [String(asked)]
  const received = items.filter((item) => item.type === 'circuit').map((item) => item.value as CircuitItem)
  if (received.length > 0) {
    const files = received.flatMap((circuit) => circuit.file?.path ?? [])
    if (files.length < received.length) throw new ToolInputError('It received a circuit without a drawing, so there is no schematic to work on.')
    return [...new Set(files)]
  }
  const all = (await listSchematics(cwd)).map(({ file }) => file)
  if (all.length === 0) throw new ToolInputError('There is no schematic in this project.')
  return all
}

export function openDesign(file: string, cwd: string): CircuitDesign {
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
