import { execFile, spawn } from 'child_process'
import { randomBytes } from 'crypto'
import { existsSync } from 'fs'
import { createInterface } from 'readline'
import type { Duplex } from 'stream'
import { promisify } from 'util'
import { ownPrograms, type Attempt, type SpaceSystem } from './system'

const run = promisify(execFile)

const PROGRAMS = [
  '/usr', '/bin', '/sbin', '/System', '/opt', '/nix', '/dev', '/Applications/Xcode.app',
  '/Library/Apple', '/Library/Developer', '/Library/Frameworks', '/Library/Java', '/Library/Preferences/Logging',
  '/private/etc', '/private/var/select', '/private/var/db/dyld', '/private/var/db/timezone', '/private/var/db/xcode_select_link'
]
/** These are links, which have to be seen to be followed. */
const LINKS = ['/etc', '/tmp', '/var']

/**
 * Starts it with a guard beside it that waits for descriptor 3 to close. That
 * happens when the command has ended, or when Shopfloor is stopped, and then
 * the guard ends the whole group. Nothing on macOS does that by itself.
 */
const GUARDED = '{ cat <&3; kill -KILL 0; } >/dev/null 2>&1 & exec 3<&-; exec "$@"'

/**
 * Each program would look for this setting in the person's own folder, which is blocked. The system puts
 * such repeats in one line of its log, and can lose the line after it: an attempt that matters.
 */
const TEXT_ENCODING = `export __CF_USER_TEXT_ENCODING=0x${(process.getuid?.() ?? 0).toString(16).toUpperCase()}:0x0:0x0; `

/**
 * What the system's own libraries look for in every program. It stays blocked, but isn't put in the log, for
 * the same reason.
 */
const QUIET = [
  ['mach-lookup', 'global-name', 'com.apple.diagnosticd'],
  ['mach-lookup', 'global-name', 'com.apple.SystemConfiguration.configd'],
  ['sysctl-read', 'sysctl-name', 'kern.iossupportversion']
].map(([call, by, name]) => `(deny ${call} (${by} "${name}") (with no-report))\n`).join('') +
  // The guard tries to end every program it can reach, which gives hundreds of lines, and then macOS drops others
  '(deny signal (target others) (with no-report))\n'

/**
 * Adds that to the rules, which are between quotes in the command that starts a program inside them. It also
 * gives the proxy by its number: to look up the name "localhost", a program asks the system several times,
 * which is blocked, and those repeats made the log lose the attempts around them.
 */
export const quiet = (command: string): string =>
  command
    .replace(/(['"])\(version 1\)\n/, (start, quote: string) => start + (quote === '"' ? QUIET.replaceAll('"', '\\"') : QUIET))
    .replace(/((?!NO_)\b\w*_PROXY(?:_ADDRESS)?=(?:\w+:\/\/)?(?:[^@\s'"]*@)?)localhost\b/gi, (_, before: string) => `${before}127.0.0.1`)

export const mac: SpaceSystem = {
  hidden: ['/'],
  programFolders: (env) => [...PROGRAMS, ...LINKS, ...ownPrograms(env)].filter((path) => existsSync(path)),
  readable: (read, write) => [...read, ...write],
  problem: async () => (existsSync('/usr/bin/sandbox-exec') ? null : 'This Mac has no sandbox-exec, which an isolated run space needs.'),
  start: ({ argv }) => ({ program: '/bin/sh', args: ['-c', TEXT_ENCODING + GUARDED, 'sh', ...argv.map(quiet)] }),
  watch: async ({ argv }, _walls, onAttempt) => {
    // Every rule has this mark, and the system puts it in its log with each attempt it blocks
    const mark = /CMD64_\S+?_SBX/.exec(argv.join(' '))?.[0]
    if (mark == null) throw new Error('The run space has no mark to follow it by.')
    const [first, last] = ['first', 'last'].map((name) => `${mark}_${name}_${randomBytes(6).toString('hex')}`)
    const log = spawn('/usr/bin/log', ['stream', '--style', 'ndjson', '--predicate', `sender == "Sandbox" AND eventMessage CONTAINS "${mark}"`], { stdio: ['ignore', 'pipe', 'pipe'] })
    let problem = ''
    log.stderr.setEncoding('utf8').on('data', (text: string) => (problem += text))
    const ended = new Promise<never>((_, reject) => {
      log.once('error', reject)
      log.once('exit', () => reject(new Error(`macOS doesn't let this account read what it blocks, so there would be no record of it. ${problem.trim()}`)))
    })
    ended.catch(() => undefined)
    const seen = new Set<string>()
    createInterface({ input: log.stdout }).on('line', (line) => {
      // The first line only says what it filters
      if (!line.startsWith('{')) return
      const { eventMessage = '', timestamp = '' } = JSON.parse(line) as { eventMessage?: string; timestamp?: string }
      const own = [first, last].find((name) => eventMessage.includes(name))
      if (own != null) seen.add(own)
      else readLog(eventMessage, timestamp).forEach(onAttempt)
    })
    /** Is blocked itself, again and again, until that shows up in the log. The log is in order, but starts late and can leave out a line. */
    const waitFor = async (name: string): Promise<void> => {
      const rule = `(version 1)(allow default)(deny file-read-data (literal "/private/etc/hosts") (with message "${name}"))`
      const began = Date.now()
      let tries = 0
      for (const giveUp = Date.now() + 30_000; !seen.has(name); ) {
        if (Date.now() > giveUp) throw new Error('macOS took too long to say what it blocked.')
        await run('/usr/bin/sandbox-exec', ['-p', rule, '/bin/cat', '/private/etc/hosts']).catch(() => undefined)
        await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, 100))])
        tries++
      }
      process.stderr.write(`WAIT ${name.includes('_first_') ? 'first' : 'last'} ${Date.now() - began} ms, ${tries} tries\n`)
    }
    try {
      await waitFor(first)
    } catch (err) {
      log.kill()
      throw err
    }

    let guard: Duplex | null = null
    return {
      attach: (channel) => {
        guard = channel as Duplex | null
        guard?.on('error', () => undefined)
      },
      ended: () => void guard?.destroy(),
      finish: async () => {
        try {
          await waitFor(last)
        } finally {
          log.kill()
        }
      },
      programAt: () => undefined
    }
  },
  startProblem: () => null,
  follow: (pid, onMemory) => {
    // A program can leave the group and the program that started it, so each one is remembered once seen
    const known = new Map<number, string>()
    let ended = false
    const look = async (): Promise<Process[]> => {
      const all = readProcesses((await run('/bin/ps', ['-axo', 'pid=,ppid=,rss=,lstart='], { maxBuffer: 2 ** 26 })).stdout)
      const own = familyOf(pid, known, all)
      for (const p of own) known.set(p.pid, p.started)
      return own
    }
    void (async () => {
      while (!ended) {
        await look().then((own) => onMemory(own.reduce((sum, p) => sum + p.kb, 0) / 1024), () => undefined)
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
    })()
    return async () => {
      ended = true
      for (const p of await look().catch(() => [])) {
        try {
          process.kill(p.pid, 'SIGKILL')
        } catch {
          // It ended in the meantime
        }
      }
    }
  }
}

interface Process {
  pid: number
  parent: number
  kb: number
  /** Tells it apart from a later one that gets the same number. */
  started: string
}

export function readProcesses(text: string): Process[] {
  return [...text.matchAll(/^ *(\d+) +(\d+) +(\d+) +(.*\S) *$/gm)].map(([, pid, parent, kb, started]) => ({ pid: Number(pid), parent: Number(parent), kb: Number(kb), started }))
}

/** The process, those known from before, and all that any of them started. */
export function familyOf(pid: number, known: Map<number, string>, all: Process[]): Process[] {
  const own = new Set(all.filter((p) => p.pid === pid || known.get(p.pid) === p.started).map((p) => p.pid))
  for (const id of own) for (const p of all) if (p.parent === id) own.add(p.pid)
  return all.filter((p) => own.has(p.pid))
}

/** Settings that the system's own libraries look for each time a program starts. */
const SYSTEM_SETTINGS = /\/(\.CFUserTextEncoding|Preferences\/(ByHost\/)?(\.GlobalPreferences|com\.apple\.)[^/]*)$/

/** From "Sandbox: cat(1412) deny(1) file-read-data /Users/me/secret.txt", which can have "3 duplicate reports for " in front. */
export function readLog(message: string, timestamp: string): Attempt[] {
  const [, again, program, call, target] = /^(?:(\d+) duplicate reports? for )?Sandbox: (.*?)\(\d+\) deny\(\d+\) (\S+) (.*)$/m.exec(message) ?? []
  if (call == null || SYSTEM_SETTINGS.test(target)) return []
  const base = { at: new Date(timestamp.replace(' ', 'T').replace(/(\d{3})\d*([+-]\d\d)(\d\d)$/, '$1$2:$3')).toISOString(), program }
  const attempt = ((): Attempt | null => {
    if (call.startsWith('file-write')) return { ...base, kind: 'file', target, detail: 'Tried to change it' }
    if (call.startsWith('file-') || call.startsWith('process-exec')) return { ...base, kind: 'file', target, detail: 'Tried to read it' }
    if (!call.startsWith('network-')) return null
    if (target.endsWith('/mDNSResponder')) return { ...base, kind: 'network', target: 'DNS', detail: 'Looked up a name without the proxy' }
    if (target.startsWith('/')) return { ...base, kind: 'file', target, detail: 'Tried to connect to it' }
    // It only tells the port
    if (target.startsWith('remote:*:')) return { ...base, kind: 'network', target: target.replace('remote:*:', 'port '), detail: 'Tried to connect without the proxy' }
    return { ...base, kind: 'network', target, detail: call === 'network-outbound' ? 'Tried to connect without the proxy' : 'Tried to open a port' }
  })()
  return attempt == null ? [] : Array.from({ length: Number(again ?? 1) }, () => attempt)
}
