import { readFileSync } from 'fs'
import { homedir } from 'os'
import { join, resolve } from 'path'
import { parse } from 'yaml'
import { parseRunSpace, type RunSpaceLimits } from '../../shared/run-space'
import { dataFolder } from '../data-files'
import { copyOf, projectOf } from '../project-folder'

/**
 * The limits for a command in `cwd`. Always from the project's own pipeline file
 * and not from the one in a run's copy: an agent could have changed that.
 */
export function readLimits(cwd: string): RunSpaceLimits {
  let text: string
  try {
    text = readFileSync(join(projectOf(cwd), 'shopfloor.yaml'), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return parseRunSpace(undefined)
    throw err
  }
  return parseRunSpace((parse(text) as { run_space?: unknown } | null)?.run_space)
}

/** Settings of the AI tools, which can name programs to start. The next agent in this copy would start them outside. */
const AGENT_SETTINGS = ['.claude', '.codex', '.grok', '.mcp.json']

/** What a command may never change, whatever its limits say: with these it could widen them, or have others do things for it. */
export function lockedPaths(cwd: string): string[] {
  const project = projectOf(cwd)
  const copy = copyOf(cwd)
  const data = join(project, '.shopfloor')
  return [
    join(project, 'shopfloor.yaml'),
    join(project, '.git'),
    // In a run's copy it is a file that names the git data to use
    ...(copy === project ? [data] : [join(copy, '.git'), dataFolder(cwd), join(data, 'snapshots'), ...['state.db', 'state.db-wal', 'state.db-shm'].map((name) => join(data, name))]),
    ...AGENT_SETTINGS.map((name) => join(copy, name)),
    join(homedir(), '.shopfloor')
  ]
}

/** The folders in the limits as full paths. Those of the project are the ones in the run's copy. */
export function limitFolders({ read, write }: RunSpaceLimits, cwd: string): { read: string[]; write: string[] } {
  const base = copyOf(cwd)
  const full = (path: string): string => (/^~(?=$|[\\/])/.test(path) ? join(homedir(), path.slice(1)) : resolve(base, path))
  return { read: read.map(full), write: write.map(full) }
}
