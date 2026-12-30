import { createHash } from 'crypto'
import { mkdir, writeFile } from 'fs/promises'
import { dirname, join } from 'path'
import type { FileLink } from '../shared/item-types'
import { projectOf } from './project-folder'

/** Shopfloor's own files of a project, which items link with `in: 'data'`. Not in a run's copy, and never committed. */
export function dataFolder(cwd: string): string {
  return join(projectOf(cwd), '.shopfloor', 'files')
}

/** Keeps a file that a tool made, and returns the link to it for an item. `path` has / between folders. */
export async function saveDataFile(cwd: string, path: string, content: string | Uint8Array, mediaType?: string): Promise<FileLink & { sha256: string }> {
  const file = join(dataFolder(cwd), ...path.split('/'))
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, content, { flag: 'wx' })
  return { path, in: 'data', bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex'), ...(mediaType != null ? { mediaType } : {}) }
}
