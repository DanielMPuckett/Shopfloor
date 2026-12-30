import { accessSync, constants, existsSync, readdirSync, readFileSync } from 'fs'
import { delimiter, join } from 'path'
import { Trace, traced } from './linux-trace'
import { ownPrograms, type SpaceSystem } from './system'

const onPath = (program: string): boolean =>
  (process.env['PATH'] ?? '').split(delimiter).some((folder) => {
    try {
      accessSync(join(folder, program), constants.X_OK)
      return true
    } catch {
      return false
    }
  })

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

export const linux: SpaceSystem = {
  programFolders: (env) => ['/usr', '/bin', '/sbin', '/lib', '/lib32', '/lib64', '/etc', '/opt', '/nix', '/snap', ...ownPrograms(env)].filter((folder) => existsSync(folder)),
  hidden: ['/'],
  // A folder is opened for reading after the ones for writing, and would close those inside it
  readable: (read, write) => read.flatMap((folder) => without(folder, write)),
  start: ({ argv }) => traced(argv),
  watch: async (_wrapped, walls, onAttempt) => {
    const trace = new Trace(walls, onAttempt)
    return {
      attach: (calls) => void calls?.setEncoding('utf8').on('data', (text: string) => trace.add(text)),
      finish: async () => undefined,
      programAt: (at) => trace.programAt(at),
      // Everything it started ends with it: they share a space for processes
      follow: (pid, onMemory) => {
        const timer = setInterval(() => onMemory(memoryOf(pid)), 250)
        return async () => clearInterval(timer)
      }
    }
  },
  problem: async () => {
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
  gaps: []
}

function memoryOf(pid: number): number {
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
