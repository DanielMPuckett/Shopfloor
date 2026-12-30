import { accessSync, constants, existsSync, readdirSync, readFileSync } from 'fs'
import { homedir } from 'os'
import { traced } from './linux-trace'
import { basename, delimiter, dirname, join } from 'path'

// ---------------------------------------------------------------------------
// What differs between the systems. Everything else in this folder is the same.
// ---------------------------------------------------------------------------

export interface SpaceSystem {
  /** What programs need to start, besides the folders in the limits. */
  programFolders: (env: NodeJS.ProcessEnv) => string[]
  /** The folders to read, in a form in which the ones to write inside them stay writable. */
  aroundWritable: (read: string[], write: string[]) => string[]
  /** Starts a command line so that its calls can be read from descriptor 3. Null when the walls report by themselves. */
  traced: ((command: string) => { program: string; args: string[] }) | null
  /** Why this computer can't make a run space, with what to do about it. Null when it can. */
  problem: () => string | null
  /** Why it could not start, seen from what it printed, or null when the command itself failed. */
  startProblem: (printed: string) => string | null
  /** The memory in MB of a process and everything it started. */
  memoryOf: (pid: number) => number
}

const onPath = (program: string): boolean =>
  (process.env['PATH'] ?? '').split(delimiter).some((folder) => {
    try {
      accessSync(join(folder, program), constants.X_OK)
      return true
    } catch {
      return false
    }
  })

/** Programs that the person installed in their own folder, such as Node.js with nvm. */
export function ownPrograms(env: NodeJS.ProcessEnv, home = homedir()): string[] {
  return (env['PATH'] ?? '').split(delimiter).filter((folder) => folder.startsWith(home) && existsSync(folder)).map((folder) => {
    // Only a whole Node.js or Python: the folder around another "bin" can hold sign-ins
    const around = dirname(folder)
    return basename(folder) === 'bin' && ['include/node', 'pyvenv.cfg'].some((mark) => existsSync(join(around, mark))) ? around : folder
  })
}

/** `folder` itself, or everything in it except `apart`. */
export function without(folder: string, apart: string[]): string[] {
  const inside = apart.filter((path) => path === folder || path.startsWith(folder === '/' ? '/' : `${folder}/`))
  if (inside.length === 0) return [folder]
  if (inside.includes(folder)) return []
  return readdirSync(folder).flatMap((name) => without(join(folder, name), inside))
}

function readText(path: string): string {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}

const BWRAP_PROFILE = '/etc/apparmor.d/bwrap-userns-restrict'
const LINUX_PACKAGES = { bwrap: 'bubblewrap', socat: 'socat', rg: 'ripgrep', strace: 'strace' }

const linux: SpaceSystem = {
  programFolders: (env) => ['/usr', '/bin', '/sbin', '/lib', '/lib32', '/lib64', '/etc', '/opt', '/nix', '/snap', ...ownPrograms(env)].filter((folder) => existsSync(folder)),
  // A folder is opened for reading after the ones for writing, and would close those inside it
  aroundWritable: (read, write) => read.flatMap((folder) => without(folder, write)),
  traced,
  problem: () => {
    const missing = Object.entries(LINUX_PACKAGES).flatMap(([program, name]) => (onPath(program) ? [] : [name]))
    return missing.length > 0 ? `An isolated run space needs ${missing.join(', ')}. On Ubuntu and Debian: sudo apt install ${missing.join(' ')}` : null
  },
  startProblem: (printed) => {
    if (/^strace: .*(PTRACE|ptrace|Operation not permitted)/m.test(printed)) return 'This computer doesn’t let programs be watched, which a run space needs to record what it blocks. To allow it until the next restart: sudo sysctl -w kernel.yama.ptrace_scope=1'
    if (!/^(bwrap|apply-seccomp): /m.test(printed)) return null
    const commands = [
      ...(readText('/proc/sys/kernel/apparmor_restrict_unprivileged_userns').trim() === '1' ? ['sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0'] : []),
      // A second rule for bubblewrap alone, since Ubuntu 25.04. Only this error comes from it.
      ...(/^apply-seccomp: .*Permission denied/m.test(printed) && existsSync(BWRAP_PROFILE) ? [`sudo apparmor_parser -R ${BWRAP_PROFILE}`] : [])
    ]
    return commands.length > 0 ? `This computer stops programs from making a run space, as Ubuntu does since 24.04. To allow it until the next restart: ${commands.join(' && ')}` : null
  },
  memoryOf: (pid) => {
    const children = new Map<number, number[]>()
    const pages = new Map<number, number>()
    for (const name of readdirSync('/proc')) {
      if (!/^\d+$/.test(name)) continue
      try {
        // After the name, which can hold spaces and brackets: state, parent
        const stat = readFileSync(`/proc/${name}/stat`, 'utf8')
        const parent = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1])
        children.set(parent, [...(children.get(parent) ?? []), Number(name)])
        // Resident, less what is shared with other programs
        const [, resident, shared] = readFileSync(`/proc/${name}/statm`, 'utf8').split(' ').map(Number)
        pages.set(Number(name), resident - shared)
      } catch {
        // It ended in the meantime
      }
    }
    let total = 0
    for (const queue = [pid]; queue.length > 0; ) {
      const next = queue.pop() ?? 0
      total += pages.get(next) ?? 0
      queue.push(...(children.get(next) ?? []))
    }
    return (total * 4096) / 1024 ** 2
  }
}

export function spaceSystem(platform: NodeJS.Platform = process.platform): SpaceSystem {
  if (platform === 'linux') return linux
  throw new Error('An isolated run space works only on Linux for now.')
}
