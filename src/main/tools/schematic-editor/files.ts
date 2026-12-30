import { createHash } from 'crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'
import { checkedDesign, CIRCUIT_FILE, designText, emptyDesign, readDesign, type CircuitDesign } from '../../../shared/circuit/design'
import type { OpenSchematic, SchematicFile } from '../../../shared/schematics'
import { git } from '../../git'
import { isInside } from './import-kicad'

// ---------------------------------------------------------------------------
// The schematics of a project, for the screen. A file is only written over when
// it still has the content that the person saw.
// ---------------------------------------------------------------------------

/** Where a new one goes. */
const FOLDER = 'circuits'

const reason = (err: unknown): string => (err instanceof Error ? err.message.split('\n')[0] : String(err))
const markOf = (text: string): string => createHash('sha256').update(text).digest('hex')

/** The path of a schematic, which has to be in the project. */
function pathOf(project: string, file: string): string {
  const path = resolve(project, file)
  if (!isInside(project, path) || !path.endsWith(CIRCUIT_FILE)) throw new Error('This is not a schematic of this project.')
  // A link could lead out of it
  let folder = path
  while (!existsSync(folder)) folder = dirname(folder)
  if (!isInside(realpathSync.native(project), realpathSync.native(folder))) throw new Error('This schematic is outside of the project.')
  return path
}

export async function listSchematics(project: string): Promise<SchematicFile[]> {
  const files = (await git(project, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', `*${CIRCUIT_FILE}`)).split('\0').filter(Boolean)
  return [...new Set(files)]
    // Git also lists a file that was deleted and not committed yet
    .filter((file) => existsSync(join(project, file)))
    .map((file): SchematicFile => {
      const short = file.slice(file.lastIndexOf('/') + 1, -CIRCUIT_FILE.length)
      try {
        return { file, name: readDesign(readFileSync(join(project, file), 'utf8')).name }
      } catch (err) {
        return { file, name: short, problem: reason(err) }
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.file.localeCompare(b.file))
}

export function openSchematic(project: string, file: string): OpenSchematic {
  const path = pathOf(project, file)
  if (!existsSync(path)) throw new Error(`${file} is no longer there.`)
  const text = readFileSync(path, 'utf8')
  return { file, design: readDesign(text), mark: markOf(text) }
}

export function markOfSchematic(project: string, file: string): string | null {
  const path = pathOf(project, file)
  return existsSync(path) ? markOf(readFileSync(path, 'utf8')) : null
}

/** Null when the file has other content than `seen`. */
export function saveSchematic(project: string, file: string, design: CircuitDesign, seen?: string): string | null {
  const path = pathOf(project, file)
  const text = designText(checkedDesign(design))
  const now = markOfSchematic(project, file)
  if (seen != null && now !== seen) return null
  if (now === markOf(text)) return now
  mkdirSync(dirname(path), { recursive: true })
  // A file that is half written could not be read any more
  writeFileSync(`${path}.new`, text)
  renameSync(`${path}.new`, path)
  return markOf(text)
}

/** Adds a schematic under a name that no other file has. */
export function addSchematic(project: string, design: CircuitDesign): OpenSchematic {
  const words = design.name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'circuit'
  let file = `${FOLDER}/${words}${CIRCUIT_FILE}`
  for (let n = 2; existsSync(join(project, file)); n++) file = `${FOLDER}/${words}-${n}${CIRCUIT_FILE}`
  saveSchematic(project, file, design)
  return openSchematic(project, file)
}

export const createSchematic = (project: string, name: string): OpenSchematic => {
  if (name.trim() === '') throw new Error('It needs a name.')
  return addSchematic(project, emptyDesign(name.trim()))
}
