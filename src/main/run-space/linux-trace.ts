import { lstatSync, realpathSync } from 'fs'
import { basename, join, posix } from 'path'
import type { BlockedAttempt } from '../../shared/run-space'

// ---------------------------------------------------------------------------
// Sees what a command in a run space tries, with strace. strace runs outside the
// space and reads the calls from the system itself, so the command can neither
// stop nor change what is noted. The walls don't depend on it.
// ---------------------------------------------------------------------------

const CALLS = 'trace=%file,connect,sendto,clone,clone3,fork,vfork'

/** The shell command that runs `command` with every call it makes written to file descriptor 3. */
export function traced(command: string): { program: string; args: string[] } {
  const args = ['-f', '--seccomp-bpf', '-qqq', '-y', '--decode-pids=comm,pidns', '-ttt', '-e', CALLS, '-e', 'status=!unfinished,detached', '-e', 'signal=none', '-o', '|exec cat >&3']
  // Without descriptor 3, or the command could write to it. And when Shopfloor is stopped, all of it stops.
  return { program: 'setpriv', args: ['--pdeathsig', 'KILL', 'strace', ...args, 'sh', '-c', `exec 3>&-; exec setpriv --pdeathsig KILL sh -c "$1"`, 'sh', command] }
}

export interface TraceWalls {
  /** The folder it starts in. */
  cwd: string
  /** What it can see. */
  visible: string[]
  writable: string[]
  /** What it can't change inside the writable folders. */
  locked: string[]
}

export type SeenAttempt = Omit<BlockedAttempt, 'times'>

const LINE = /^(\d+)<(.*?)> (\d{10}\.\d{6}) (\w+)\((.*)\) += (-?\d+|\?)(.*)$/s
/** Each path in a call, with the folder it starts from when the call names that. */
const PATHS = /(?:(?:AT_FDCWD|\d+)<((?:[^<>\\]|\\.)*)>, )?"((?:[^"\\]|\\.)*)"/g
const ADDRESS = /sin6?_port=htons\((\d+)\).*?(?:inet_addr\(|inet_pton\(AF_INET6, )"([^"]+)"/
const CHANGES = /^(mkdir|mknod|unlink|rmdir|rename|link|symlink|truncate|chmod|fchmodat|l?chown|fchownat|utime|futimesat|l?setxattr|l?removexattr)/
/** About the computer rather than a person's files. Programs look here each time they start. */
const SYSTEM_INFO = ['/proc', '/sys', '/dev']

/** Any other error is about the file itself, such as one that exists already. */
const REFUSED = / (ENOENT|EACCES|EPERM|EROFS|EXDEV) /
/** These work on a link itself, not on what it leads to. */
const ON_LINK = /^(mkdir|rmdir|unlink|rename|link|symlink|lchown|l(set|remove)xattr|lstat|readlink)|AT_SYMLINK_NOFOLLOW/

const within = (path: string, folder: string): boolean => path === folder || path.startsWith(folder === '/' ? '/' : `${folder}/`)

export class Trace {
  /** When which program used the way out, to tell who asked for an address that was refused there. */
  private readonly proxyUses: Array<{ at: number; program: string }> = []
  private readonly programs = new Map<string, string>()
  private readonly folders = new Map<string, string>()
  private readonly allowed = new Set<string>()
  /** Which name server to ask. Programs look here each time, and on many computers it is a link to a hidden folder. */
  private readonly resolver = realPath('/etc/resolv.conf')
  private rest = ''
  private started = false

  constructor(private readonly walls: TraceWalls, private readonly onAttempt: (attempt: SeenAttempt) => void) {}

  add(text: string): void {
    const lines = (this.rest + text).split('\n')
    this.rest = lines.pop() ?? ''
    for (const line of lines) this.read(line)
  }

  programAt(at: string): string | undefined {
    const time = Date.parse(at)
    return this.proxyUses.findLast((use) => use.at <= time)?.program
  }

  private read(line: string): void {
    const [, pid, thread, seconds, call, args, result, after] = LINE.exec(line) ?? []
    if (pid == null) return
    const done = result !== '?' && !result.startsWith('-')

    if (/^v?fork$|^clone/.test(call)) {
      const child = /\/\* (\d+) in strace/.exec(after)?.[1] ?? result
      for (const known of [this.programs, this.folders]) {
        const own = known.get(pid)
        // The new program can have started before this line
        if (done && own != null && !known.has(child)) known.set(child, own)
      }
      return
    }
    if (call === 'execve' && done) {
      const path = /"((?:[^"\\]|\\.)*)"/.exec(args)?.[1]
      if (path != null) this.programs.set(pid, basename(decode(path)))
      // Before this come the programs that build the walls
      if (thread === 'apply-seccomp') this.started = true
      return
    }
    if (!this.started) return

    const time = Number(seconds) * 1000
    const program = this.programs.get(pid) ?? thread
    const found = (kind: 'file' | 'network', target: string, detail: string): void => this.onAttempt({ at: new Date(time).toISOString(), kind, target, detail, program })

    if (call === 'connect' || call === 'sendto') {
      const [, port, host] = ADDRESS.exec(args) ?? []
      if (host != null) {
        const own = /^127\.|^::1$|^::ffff:127\./.test(host)
        if (port === '53') found('network', host.includes(':') ? `[${host}]:53` : `${host}:53`, 'Looked up a name without the proxy')
        else if (!own) found('network', host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`, 'Tried to connect without the proxy')
        else if (['3128', '1080'].includes(port)) this.proxyUses.push({ at: time, program })
        return
      }
      const socket = /sun_path="((?:[^"\\]|\\.)*)"/.exec(args)?.[1]
      if (socket != null && !done) this.check(decode(socket), false, false, false, (target) => found('file', target, 'Tried to connect to it'))
      return
    }

    // A folder named by the call says where this program is, for calls that don't
    const here = /AT_FDCWD<((?:[^<>\\]|\\.)*)>/.exec(args)?.[1]
    if (here != null) this.folders.set(pid, decode(here))
    const base = this.folders.get(pid) ?? this.walls.cwd
    let paths = [...args.matchAll(PATHS)].map(([, folder, path]) => posix.resolve(folder != null ? decode(folder) : base, decode(path)))
    if (call === 'chdir' && done && paths.length > 0) this.folders.set(pid, paths[0])
    const change = CHANGES.test(call) || (/^(open|creat)/.test(call) && (call === 'creat' || /O_(WRONLY|RDWR|CREAT|TRUNC)/.test(args)))
    // The first of these is only the text in the link. Other calls can have more text after their path.
    if (call.startsWith('symlink')) paths = paths.slice(1)
    else if (!/^(rename|link)/.test(call)) paths = paths.slice(0, 1)
    if (done ? !change : !REFUSED.test(after)) return
    for (const path of paths) this.check(path, change, change && / EROFS /.test(after), ON_LINK.test(`${call}(${args}`), (target) => found('file', target, change ? 'Tried to change it' : 'Tried to read it'))
  }

  private check(path: string, change: boolean, refused: boolean, onLink: boolean, found: (target: string) => void): void {
    const key = `${change ? 'w' : 'r'}${onLink ? 'l' : ''}${path}`
    if (this.allowed.has(key)) return
    const { visible, writable, locked } = this.walls
    const real = onLink ? join(realPath(posix.dirname(path)), posix.basename(path)) : realPath(path)
    const blocked =
      !SYSTEM_INFO.some((folder) => within(path, folder)) &&
      (change
        ? refused || !writable.some((folder) => within(real, folder)) || locked.some((folder) => within(real, folder))
        : real !== this.resolver && isThere(real) && ![...visible, ...writable].some((folder) => within(real, folder)))
    if (blocked) found(real)
    // Where the command can change files, the same path can lead elsewhere later
    else if (this.allowed.size < 100_000 && !writable.some((folder) => within(path, folder))) this.allowed.add(key)
  }
}

function isThere(path: string): boolean {
  try {
    return lstatSync(path, { throwIfNoEntry: false }) != null
  } catch {
    // Something on the way there is a file, or closed to this person too
    return false
  }
}

/** Where a path leads, also when the last part of it doesn't exist. */
function realPath(path: string): string {
  try {
    return realpathSync.native(path)
  } catch {
    const parent = posix.dirname(path)
    return parent === path ? path : join(realPath(parent), posix.basename(path))
  }
}

const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', v: '\v', f: '\f' }

/** strace writes everything outside plain text as the number of each byte. */
function decode(text: string): string {
  if (!text.includes('\\')) return text
  const plain = text.replace(/\\([0-7]{1,3}|.)/gs, (_, code: string) => (/^[0-7]/.test(code) ? String.fromCharCode(parseInt(code, 8)) : (ESCAPES[code] ?? code)))
  return Buffer.from(plain, 'latin1').toString('utf8')
}
