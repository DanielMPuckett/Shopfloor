import type { ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { homedir } from 'os'
import { basename, delimiter, dirname, join } from 'path'
import type { Readable } from 'stream'
import type { BlockedAttempt } from '../../shared/run-space'

// ---------------------------------------------------------------------------
// What differs between the systems. Everything else in this folder is the same.
// ---------------------------------------------------------------------------

export type Attempt = Omit<BlockedAttempt, 'times'>

export interface Walls {
  /** The folder the command starts in. */
  cwd: string
  /** What it can see. */
  visible: string[]
  writable: string[]
  /** What it can't change inside the writable folders. */
  locked: string[]
}

/** The command line that puts a command behind the walls. */
export interface Wrapped {
  argv: string[]
  env: NodeJS.ProcessEnv
}

/** Notes what the command tries. */
export interface Watch {
  /** Called when it has started, with what comes from descriptor 3. */
  attach: (channel: Readable | null) => void
  /** Called when the command itself has ended, which can be before all that it started. */
  ended?: () => void
  /** Called when all has ended. Resolves when everything it tried is noted. */
  finish: () => Promise<void>
  /** Which program asked the proxy for an address at that time, when the system tells. */
  programAt: (at: string) => string | undefined
}

export interface SpaceSystem {
  /** Closed for reading, except for the folders it is given. */
  hidden: string[]
  /** What programs need to start, besides the folders in the limits. */
  programFolders: (env: NodeJS.ProcessEnv) => string[]
  /** What to open for reading, for the folders it may read and those it may write. */
  readable: (read: string[], write: string[]) => string[]
  /** Why this computer can't make a run space, with what to do about it. Null when it can. */
  problem: () => Promise<string | null>
  /** The program to start for a command behind the walls. When Shopfloor is stopped, it has to end too. */
  start: (wrapped: Wrapped) => { program: string; args: string[] }
  watch: (wrapped: Wrapped, walls: Walls, onAttempt: (attempt: Attempt) => void) => Promise<Watch>
  /** Why it could not start, seen from what it printed, or null when the command itself failed. */
  startProblem: (printed: string) => string | null
  /** Tells the memory in MB of a process and all it started, again and again. Returns what ends that and all of them. */
  follow: (pid: NonNullable<ChildProcess['pid']>, onMemory: (mb: number) => void) => () => Promise<void>
}

/** Programs that the person installed in their own folder, such as Node.js with nvm. */
export function ownPrograms(env: NodeJS.ProcessEnv, home = homedir()): string[] {
  return (env['PATH'] ?? '').split(delimiter).filter((folder) => folder.startsWith(home) && existsSync(folder)).map((folder) => {
    // Only a whole Node.js or Python: the folder around another "bin" can hold sign-ins
    const around = dirname(folder)
    return basename(folder) === 'bin' && ['include/node', 'pyvenv.cfg'].some((mark) => existsSync(join(around, mark))) ? around : folder
  })
}

export async function spaceSystem(platform: NodeJS.Platform = process.platform): Promise<SpaceSystem> {
  if (platform === 'linux') return (await import('./linux')).linux
  if (platform === 'darwin') return (await import('./mac')).mac
  throw new Error('An isolated run space works only on Linux and macOS for now.')
}
