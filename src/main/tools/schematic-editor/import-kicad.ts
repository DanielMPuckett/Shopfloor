import { existsSync, readFileSync, realpathSync, writeFileSync } from 'fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'path'
import { CIRCUIT_FILE, designText } from '../../../shared/circuit/design'
import { readKicad, type KicadImport } from '../../../shared/circuit/kicad/read'
import { circuitItem } from '../../../shared/circuit/nets'
import type { ToolMeasure } from '../../../shared/tools'
import type { RunToolAction } from '../actions'
import { ToolInputError } from '../input-error'

export const isInside = (folder: string, path: string): boolean => {
  const way = relative(folder, path)
  return !isAbsolute(way) && way !== '..' && !way.startsWith(`..${sep}`)
}

/** Reads a KiCad project from its main sheet. Its other sheets have to be inside `root`. */
export function openKicad(file: string, root: string = dirname(file)): KicadImport {
  const folder = realpathSync(root)
  const main = relative(folder, realpathSync(file)).split(sep).join('/')
  return readKicad(main, (path) => {
    const full = resolve(folder, path)
    if (!existsSync(full)) return null
    if (!isInside(folder, realpathSync(full))) throw new Error(`The sheet ${path} is outside of the folder.`)
    return readFileSync(full, 'utf8')
  })
}

export const importKicad: RunToolAction = ({ options, cwd }) => {
  const file = resolve(cwd, String(options['file']))
  if (!existsSync(file)) throw new ToolInputError(`There is no file ${String(options['file'])}.`)
  if (!isInside(realpathSync(cwd), realpathSync(file))) throw new ToolInputError('The KiCad project has to be in this project.')
  const to = resolve(cwd, String(options['to'] ?? join(dirname(String(options['file'])), `${basename(file).replace(/\.[^.]+$/, '')}${CIRCUIT_FILE}`)))
  if (!isInside(cwd, to) || !to.endsWith(CIRCUIT_FILE)) throw new ToolInputError(`"to" has to be a file in this project that ends in ${CIRCUIT_FILE}.`)

  const { design, leftOut } = openKicad(file, cwd)
  const text = designText(design)
  if (existsSync(to) && readFileSync(to, 'utf8') !== text && options['replace'] !== true) {
    throw new ToolInputError(`${relative(cwd, to)} is already there, with other content. Choose another name, or use --replace.`)
  }
  writeFileSync(to, text)
  const item = circuitItem(design, { path: relative(cwd, to).split(sep).join('/') })
  return {
    passed: true,
    summary: `Imported "${design.name}"${leftOut.length > 0 ? `. Not imported: ${leftOut.map((l) => l.what).join(', ')}` : ''}`,
    measures: [
      { name: 'Sheets', value: Object.keys(design.sheets).length },
      { name: 'Parts', value: item.parts.length },
      { name: 'Connections', value: item.nets.filter((net) => net.pins.length > 1).length },
      ...leftOut.map(({ what, count, sheets }): ToolMeasure => ({ name: `Not imported: ${what}`, value: sheets.length > 0 ? `${count} on ${sheets.join(', ')}` : count }))
    ],
    items: [{ type: 'circuit', value: item }]
  }
}
