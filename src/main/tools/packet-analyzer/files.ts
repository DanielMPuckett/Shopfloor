import { createHash } from 'crypto'
import { constants, createReadStream, existsSync, realpathSync, statSync } from 'fs'
import { copyFile, mkdir, readdir, stat, writeFile } from 'fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'path'
import { EXAMPLE_NAME, exampleCapture } from '../../../shared/capture/example'
import type { CaptureItem, EvidenceItem } from '../../../shared/item-types'
import type { PortItem } from '../../../shared/pipeline-types'
import type { CaptureEntry, CaptureSummary, TalkRow } from '../../../shared/captures'
import { dataFolder } from '../../data-files'
import { git } from '../../git'
import { isInside } from '../schematic-editor/import-kicad'

export const CAPTURE_FILE = /\.(pcap|pcapng|cap)$/i
/** In the data folder: recorded here, or brought in from outside of the project. */
export const KEPT = 'captures'

/** The captures of a project, the newest first. */
export async function listCaptures(project: string): Promise<CaptureEntry[]> {
  const files = (await git(project, 'ls-files', '-z', '--cached', '--others', '--exclude-standard')).split('\0').filter((f) => CAPTURE_FILE.test(f))
  const kept = await readdir(join(dataFolder(project), KEPT)).catch(() => [])
  const entries = await Promise.all(
    [...[...new Set(files)].map((path) => ({ path })), ...kept.filter((f) => CAPTURE_FILE.test(f)).map((f) => ({ path: `${KEPT}/${f}`, in: 'data' as const }))].map(async (file): Promise<CaptureEntry[]> => {
      // Git also lists a file that was deleted and not committed yet
      const info = await stat(join('in' in file ? dataFolder(project) : project, file.path)).catch(() => null)
      return info?.isFile() === true ? [{ file, name: basename(file.path), bytes: info.size, at: info.mtime.toISOString() }] : []
    })
  )
  return entries.flat().sort((a, b) => b.at.localeCompare(a.at) || a.name.localeCompare(b.name))
}

/** The path of a capture that is in the project, or that Shopfloor keeps for it. */
export function captureAt(project: string, file: CaptureEntry['file']): string {
  const root = file.in === 'data' ? dataFolder(project) : project
  const path = resolve(root, file.path)
  if (!isInside(root, path)) throw new Error('This capture is outside of the project.')
  if (!existsSync(path)) throw new Error(`${file.path} is no longer there.`)
  // A link could lead out of it
  if (!isInside(realpathSync.native(root), realpathSync.native(path))) throw new Error('This capture is outside of the project.')
  return path
}

/** Writes the sample of the lesson, again each time, and returns its path. */
export async function sampleCapture(project: string): Promise<string> {
  const path = join(dataFolder(project), KEPT, EXAMPLE_NAME)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, exampleCapture())
  return path
}

async function hashOf(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const part of createReadStream(path)) hash.update(part as Buffer)
  return hash.digest('hex')
}

/** What other tools get. A file from outside of the project is copied to Shopfloor's own files. */
export async function captureItem(project: string, { path, name, packets, seconds, startedAt }: CaptureSummary): Promise<PortItem> {
  const sha256 = await hashOf(path)
  let link: CaptureItem['file']
  const about = { bytes: statSync(path).size, sha256, mediaType: 'application/vnd.tcpdump.pcap' }
  const inside = [{ root: dataFolder(project), in: 'data' as const }, { root: project, in: 'project' as const }].find(({ root }) => isInside(root, path))
  if (inside != null) link = { path: relative(inside.root, path).split(sep).join('/'), in: inside.in, ...about }
  else {
    const kept = `${KEPT}/${sha256.slice(0, 8)}-${name.replace(/[^\w.-]+/g, '-')}`
    const to = join(dataFolder(project), ...kept.split('/'))
    await mkdir(dirname(to), { recursive: true })
    if (!existsSync(to)) await copyFile(path, to, constants.COPYFILE_FICLONE)
    link = { path: kept, in: 'data', ...about }
  }
  const value: CaptureItem = { name, kind: 'network', file: link, packets, durationSeconds: seconds, ...(startedAt != null ? { startedAt } : {}) }
  return { type: 'capture', version: 1, value }
}

/** What went wrong in one conversation, with the capture that shows it. */
export function evidenceItem({ value }: PortItem, { a, b, protocol, packets, troubles }: TalkRow): PortItem {
  const { name, file } = value as CaptureItem
  const what = troubles.map((t) => `${t.text}${t.no != null ? ` (packet ${t.no})` : ''}. ${t.about}`)
  return {
    type: 'evidence',
    version: 1,
    value: {
      name: `${a} to ${b}${troubles.length > 0 ? `: ${troubles[0].text}` : ''}`,
      source: 'Packet analyzer',
      at: new Date().toISOString(),
      file: { ...file, sha256: file.sha256 ?? '' },
      note: [`${packets} packets of ${protocol} between ${a} and ${b}, in ${name}.`, ...what].join('\n')
    } satisfies EvidenceItem
  }
}
