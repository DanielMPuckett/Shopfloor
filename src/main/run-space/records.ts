import { createHash } from 'crypto'
import { existsSync } from 'fs'
import { readdir, readFile } from 'fs/promises'
import { homedir } from 'os'
import { dirname, join, relative, sep } from 'path'
import type { FileLink } from '../../shared/item-types'
import type { PortItem } from '../../shared/pipeline-types'
import { runSpaceLimits, type Allowance, type BlockedAttempt, type RunSpaceRecord, type RunSpaceSummary } from '../../shared/run-space'
import { dataFolder } from '../data-files'
import { copyOf } from '../project-folder'
import { limitFolders, lockedPaths, readLimits } from './limits'

/** Where the record of each run is, in the project's data. */
export const RECORDS = 'run-spaces'

const MOST_LISTED = 100

type Saved = Omit<RunSpaceRecord, 'id' | 'blocked' | 'items'> & { blocked: BlockedAttempt[] }

async function read(cwd: string, id: string): Promise<Saved> {
  return JSON.parse(await readFile(join(dataFolder(cwd), RECORDS, `${id}.json`), 'utf8')) as Saved
}

/** The runs in the project and in its runs' copies, newest first. */
export async function listRecords(cwd: string): Promise<RunSpaceSummary[]> {
  const files = await readdir(join(dataFolder(cwd), RECORDS)).catch(() => [] as string[])
  const ids = files.filter((file) => file.endsWith('.json')).map((file) => file.slice(0, -'.json'.length)).sort().reverse().slice(0, MOST_LISTED)
  const found = await Promise.all(
    ids.map(async (id): Promise<RunSpaceSummary[]> => {
      try {
        const { command, startedAt, passed, exitCode, stoppedBy, blocked, moreBlocked } = await read(cwd, id)
        return [{ id, command, startedAt, passed, exitCode, ...(stoppedBy != null ? { stoppedBy } : {}), tried: blocked.length + moreBlocked }]
      } catch {
        // Cut off while it was written, or changed by hand
        return []
      }
    })
  )
  return found.flat()
}

export async function readRecord(cwd: string, id: string): Promise<RunSpaceRecord> {
  if (!/^[\w-]+$/.test(id)) throw new Error('There is no such run.')
  const path = `${RECORDS}/${id}.json`
  const content = await readFile(join(dataFolder(cwd), ...path.split('/')))
  const saved = JSON.parse(String(content)) as Saved
  const file = { path, in: 'data' as const, bytes: content.byteLength, sha256: createHash('sha256').update(content).digest('hex'), mediaType: 'application/json' }
  return { ...saved, id, items: recordItems(saved, file), blocked: saved.blocked.map((attempt) => ({ ...attempt, allow: allowanceFor(cwd, attempt) })) }
}

export const whatHappened = ({ detail, program, times }: BlockedAttempt): string => `${detail}${program != null ? `, by ${program}` : ''}${times > 1 ? `, ${times} times` : ''}`

/** The same record twice: to read, and as a file whose hash shows that nobody changed it. */
export function recordItems({ command, startedAt, blocked, moreBlocked }: Pick<Saved, 'command' | 'startedAt' | 'blocked' | 'moreBlocked'>, file: FileLink & { sha256: string }): PortItem[] {
  const lines = blocked.map((attempt) => ({ text: `Blocked ${attempt.target}: ${whatHappened(attempt)}`, at: attempt.at, level: 'warning', source: attempt.program ?? 'unknown program' }))
  const more = moreBlocked > 0 ? [{ text: `And ${moreBlocked} more`, level: 'warning' }] : []
  return [
    { type: 'log', value: { name: 'Blocked in the run space', lines: [...lines, ...more] } },
    { type: 'evidence', value: { name: 'Record of the run space', source: 'Isolated run space', at: startedAt, file, note: command } }
  ]
}

const within = (path: string, folder: string): boolean => path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep)

/** The least that would allow this attempt, or null when no limit can. */
export function allowanceFor(cwd: string, { kind, target, detail }: BlockedAttempt, home = homedir()): Allowance | null {
  if (kind === 'network') {
    // What goes around the proxy stays blocked, whatever is on the list
    if (/without the proxy|open a port/.test(detail) || !runSpaceLimits.shape.network.safeParse([target]).success) return null
    return { list: 'network', entry: target.toLowerCase() }
  }
  if (lockedPaths(cwd).some((locked) => within(target, locked))) return null
  const short = (path: string): string => (within(path, copyOf(cwd)) ? relative(copyOf(cwd), path) || '.' : within(path, home) ? join('~', relative(home, path)) : path)
  if (/read it/.test(detail)) return existsSync(target) ? { list: 'read', entry: short(target) } : null
  // Connecting to another program's socket could hand it the whole computer
  if (!/change it/.test(detail)) return null
  let path = target
  while (!existsSync(path) && dirname(path) !== path) path = dirname(path)
  // Already there and still refused, or so wide that it holds everything
  const { write } = limitFolders(readLimits(cwd), cwd)
  if (write.some((folder) => within(path, folder)) || within(home, path) || within(copyOf(cwd), path)) return null
  return { list: 'write', entry: short(path) }
}
