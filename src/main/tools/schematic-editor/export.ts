import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { basename, dirname, join, relative, resolve, sep } from 'path'
import { CIRCUIT_FILE, sheetUses, type CircuitDesign } from '../../../shared/circuit/design'
import { readKicad } from '../../../shared/circuit/kicad/read'
import { writeKicad, writeNetlist } from '../../../shared/circuit/kicad/write'
import { circuitItem } from '../../../shared/circuit/nets'
import { sheetSvg } from '../../../shared/circuit/svg'
import type { PortItem } from '../../../shared/pipeline-types'
import type { ToolMeasure } from '../../../shared/tools'
import type { RunToolAction } from '../actions'
import { ToolInputError } from '../input-error'
import { isInside } from './import-kicad'
import { filesOf, openDesign } from './received'

const FORMS = ['kicad', 'netlist', 'pictures', 'pdf'] as const
type Form = (typeof FORMS)[number]

/** A PDF says when it was made, which is no change. */
const undated = (bytes: Buffer): string => bytes.toString('latin1').replace(/\(D:\d{14}Z\)|\/ID \[[^\]]*\]/g, '')

/** Leaves a file alone that already says the same. One that doesn't may have been changed by a person. */
function put(path: string, content: string | Buffer, replace: boolean, cwd: string): void {
  const bytes = Buffer.from(content)
  if (existsSync(path)) {
    if (undated(readFileSync(path)) === undated(bytes)) return
    if (!replace) throw new ToolInputError(`${relative(cwd, path)} is already there, with other content. Choose another folder, or use --replace.`)
  }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, bytes)
}

/** The connections of a design, to compare. */
export const connectionsOf = (design: CircuitDesign): string[] =>
  circuitItem(design).nets.map((net) => net.pins.map((p) => `${p.ref}.${p.pin}`).sort().join(' ')).sort()

/** The files of a KiCad project. Reads them back first, so that a circuit never changes on its way out. */
export function kicadFiles(design: CircuitDesign, name: string): Record<string, string> {
  const { files, main } = writeKicad(design, name)
  const [ours, theirs] = [design, readKicad(main, (path) => files[path] ?? null).design].map(connectionsOf)
  if (ours.join('\n') !== theirs.join('\n')) throw new Error('This circuit can’t be written for KiCad without a change in its connections. Please report this to the makers of Shopfloor.')
  return files
}

export const exportAction: RunToolAction = async (input) => {
  const { cwd, options } = input
  const asked = String(options['as'] ?? FORMS.join()).split(',').map((form) => form.trim()).filter(Boolean)
  const wrong = asked.find((form) => !FORMS.some((known) => known === form))
  if (wrong != null) throw new ToolInputError(`"as" can't be "${wrong}". Choose from ${FORMS.join(', ')}.`)
  const wants = (form: Form): boolean => asked.includes(form)
  const replace = options['replace'] === true
  const files = await filesOf(input)
  const items: PortItem[] = []
  const written: string[] = []
  const measures: ToolMeasure[] = []
  for (const file of files) {
    const design = openDesign(file, cwd)
    const base = basename(file).replace(CIRCUIT_FILE, '').replace(/\.kicad_sch$/, '')
    const folder = resolve(cwd, String(options['to'] ?? join(dirname(file), `${base}-export`)), ...(options['to'] != null && files.length > 1 ? [base] : []))
    if (!isInside(cwd, folder)) throw new ToolInputError('"to" has to be a folder in this project.')
    const save = (name: string, content: string | Buffer): string => {
      const path = join(folder, name)
      put(path, content, replace, cwd)
      const short = relative(cwd, path).split(sep).join('/')
      written.push(short)
      return short
    }
    if (wants('kicad')) {
      const paths = Object.entries(kicadFiles(design, base)).map(([name, text]) => save(`kicad/${name}`, text))
      measures.push({ name: `KiCad project, ${file}`, value: 'Same connections', ok: true })
      items.push({ type: 'project-files', value: { files: paths.map((path) => ({ path })) } })
    }
    if (wants('netlist')) items.push({ type: 'project-files', value: { files: [{ path: save(`${base}.net`, writeNetlist(design, basename(file))) }] } })
    if (wants('pictures')) {
      const taken = new Set<string>()
      for (const use of sheetUses(design)) {
        const sheet = [base, ...use.names.map((name) => name.replace(/[^\p{L}\p{N} _.-]+/gu, '-'))].join(' - ')
        let name = sheet
        for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${sheet} ${n}`
        taken.add(name.toLowerCase())
        items.push({ type: 'image', value: { name, file: { path: save(`${name}.svg`, sheetSvg(design, use)), mediaType: 'image/svg+xml' } } })
      }
    }
    if (wants('pdf')) {
      // Takes a moment to load, and most commands don't need it
      const { bytes, missing } = await (await import('./pdf')).designPdf(design)
      items.push({ type: 'document', value: { name: design.name, format: 'pdf', file: { path: save(`${base}.pdf`, bytes), mediaType: 'application/pdf' } } })
      if (missing.length > 0) measures.push({ name: `Letters that show as "?" in the PDF, ${file}`, value: missing.join(' ') })
    }
  }
  return {
    passed: true,
    summary: `Wrote ${written.length} file${written.length === 1 ? '' : 's'} from ${files.length === 1 ? files[0] : `${files.length} schematics`}`,
    measures: [...measures, ...written.slice(0, 50).map((path): ToolMeasure => ({ name: 'File', value: path }))],
    items
  }
}
