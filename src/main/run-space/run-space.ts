import { randomBytes } from 'crypto'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, statSync } from 'fs'
import { rm } from 'fs/promises'
import { createRequire } from 'module'
import { tmpdir } from 'os'
import { delimiter, dirname, join, sep } from 'path'
import type { StdioOptions } from 'child_process'
import type { Readable } from 'stream'
import type { SandboxRuntimeConfig } from '@anthropic-ai/sandbox-runtime'
import type { BlockedAttempt, RunSpaceLimits, RunSpaceResult } from '../../shared/run-space'
import { killTree, killTreeOnAbort, spawnTree } from '../process-tree'
import { limitFolders, lockedPaths } from './limits'
import { Trace } from './linux-trace'
import { spaceSystem } from './system'

// ---------------------------------------------------------------------------
// Runs one command with limits that the operating system enforces on it and on
// everything it starts. sandbox-runtime (Apache-2.0) builds the walls: see
// ADR-022. It keeps one set of walls per process, so each run has a process of
// its own, which `shopfloor tool` already is.
// ---------------------------------------------------------------------------

export interface SpaceRun {
  command: string
  limits: RunSpaceLimits
  cwd: string
  /** Added to the few variables that a command gets. Nothing else is passed on: it could be a key. */
  env?: Record<string, string>
  /** What the command can read from its input. */
  input?: string
  onOutput: (text: string, from: 'stdout' | 'stderr') => void
  signal?: AbortSignal
}

/** Variables that say how to run, and hold nothing private. */
const PASSED_ON = /^(PATH|LANG|LANGUAGE|LC_\w+|TERM|TZ|COLORTERM|FORCE_COLOR|NO_COLOR)$/

const CHECK_MS = 250

let busy = false

export async function runInSpace(run: SpaceRun): Promise<RunSpaceResult> {
  if (busy) throw new Error('Another command is running in this run space.')
  // Short, because sockets go in it and their paths may not be long
  const own = realpathSync.native(mkdtempSync(join(tmpdir(), 'space-')))
  const before = { TMPDIR: process.env['TMPDIR'], CLAUDE_CODE_TMPDIR: process.env['CLAUDE_CODE_TMPDIR'] }
  busy = true
  try {
    return await start(run, own)
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value == null) delete process.env[name]
      else process.env[name] = value
    }
    busy = false
    await rm(own, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined)
  }
}

async function start({ command, limits, cwd, env = {}, input = '', onOutput, signal }: SpaceRun, own: string): Promise<RunSpaceResult> {
  const system = spaceSystem()
  const problem = system.problem()
  if (problem != null) throw new Error(problem)
  signal?.throwIfAborted()

  const [home, temp, sockets] = ['home', 'tmp', 'run'].map((name) => join(own, name))
  for (const folder of [home, temp, sockets]) mkdirSync(folder)
  const folders = limitFolders(limits, cwd)
  const gone = [...folders.read, ...folders.write].find((folder) => !existsSync(folder))
  if (gone != null) throw new Error(`${gone} is in the limits of the run space, but it doesn't exist.`)

  // sandbox-runtime closes this folder in the one it runs in, and can't when it has to make it first
  const git = join(process.cwd(), '.git')
  if (statSync(git, { throwIfNoEntry: false })?.isDirectory() === true) mkdirSync(join(git, 'hooks'), { recursive: true })

  // It makes its sockets here, so that the rest of the temporary folder can stay hidden
  process.env['TMPDIR'] = sockets
  process.env['CLAUDE_CODE_TMPDIR'] = temp
  const { SandboxManager } = await import('@anthropic-ai/sandbox-runtime')
  const helpers = helperFolder()
  const visible = [...system.programFolders(process.env), helpers, sockets, ...system.aroundWritable(folders.read, folders.write)]
  const writable = [home, temp, ...folders.write]
  const locked = lockedPaths(cwd)
  const walls: SandboxRuntimeConfig = {
    network: { allowedDomains: limits.network, deniedDomains: [], strictAllowlist: true },
    filesystem: {
      denyRead: ['/'],
      allowRead: visible.map(literally),
      allowWrite: writable.map(literally),
      denyWrite: locked.map(literally)
    },
    seccomp: { applyPath: join(helpers, 'seccomp', process.arch, 'apply-seccomp') },
    javaAgentJarPath: join(helpers, 'java-proxy-agent', 'srt-proxy-agent.jar')
  }

  const record = new AttemptRecord()
  const trace = system.traced != null ? new Trace({ cwd, visible, writable, locked }, (attempt) => record.add(attempt)) : null
  // Its own reports about files aren't needed beside a trace, and would hide those calls from it
  await SandboxManager.initialize(walls, undefined, trace == null)
  try {
    const store = SandboxManager.getSandboxViolationStore()
    const fromWalls: Attempt[] = []
    let known = store.getTotalCount()
    const unsubscribe = store.subscribe((all) => {
      const more = store.getTotalCount() - known
      known += more
      // The reports about files can be made up by the command itself, so a trace goes before them
      if (more > 0) for (const { line, timestamp } of all.slice(-more)) {
        const attempt = readAttempt(line, timestamp)
        if (trace == null || attempt.kind === 'network') fromWalls.push(attempt)
      }
    })
    const wrapped = await SandboxManager.wrapWithSandbox(command, undefined, undefined, signal, { commandId: randomBytes(16).toString('base64url') })
    const passedOn = Object.fromEntries(Object.entries(process.env).filter(([name]) => PASSED_ON.test(name)))
    // Without folders it can't see, or each command would look there first
    const path = (process.env['PATH'] ?? '').split(delimiter).filter((folder) => [...visible, ...writable].some((seen) => folder === seen || folder.startsWith(seen + sep))).join(delimiter)
    const options = { cwd, env: { ...passedOn, PATH: path, HOME: home, ...env }, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] as StdioOptions }
    const start = system.traced?.(wrapped)
    const child = start != null ? spawnTree(start.program, start.args, options) : spawnTree(wrapped, [], { ...options, shell: true })
    const calls = child.stdio[3] as Readable | null
    calls?.setEncoding('utf8').on('data', (text: string) => trace?.add(text))
    killTreeOnAbort(child, signal)
    // A command that doesn't read its input closes it
    child.stdin?.on('error', () => undefined).end(input)
    let firstErrors = ''
    for (const from of ['stdout', 'stderr'] as const) child[from]?.setEncoding('utf8').on('data', (text: string) => {
      if (from === 'stderr' && firstErrors.length < 2000) firstErrors += text
      onOutput(text, from)
    })

    const began = performance.now()
    let stoppedBy: RunSpaceResult['stoppedBy']
    let peakMemoryMb = 0
    const stop = (limit: 'memory' | 'time'): void => {
      stoppedBy ??= limit
      killTree(child)
    }
    const watch = setInterval(() => {
      peakMemoryMb = Math.max(peakMemoryMb, child.pid != null ? system.memoryOf(child.pid) : 0)
      if (peakMemoryMb > limits.memory_mb) stop('memory')
    }, CHECK_MS)
    const timer = setTimeout(() => stop('time'), limits.minutes * 60_000)
    let exitCode: number | null
    try {
      exitCode = await new Promise((resolve, reject) => {
        child.once('error', reject)
        child.once('close', resolve)
      })
    } finally {
      clearInterval(watch)
      clearTimeout(timer)
    }
    signal?.throwIfAborted()
    const notStarted = exitCode !== 0 ? system.startProblem(firstErrors) : null
    if (notStarted != null) throw new Error(notStarted)
    const seconds = Math.round((performance.now() - began) / 100) / 10
    // The last ones can still be on their way
    await new Promise((resolve) => setTimeout(resolve, 100))
    unsubscribe()
    for (const attempt of fromWalls) record.add({ ...attempt, program: trace?.programAt(attempt.at) })
    return { exitCode: stoppedBy != null ? null : exitCode, ...(stoppedBy != null ? { stoppedBy } : {}), ...record.result(), seconds, peakMemoryMb: Math.round(peakMemoryMb) }
  } finally {
    SandboxManager.cleanupAfterCommand()
    await SandboxManager.reset()
  }
}

type Attempt = Omit<BlockedAttempt, 'times'>

const MOST_LISTED = 1000

/** What was blocked, with the same attempt of the same program only once. */
class AttemptRecord {
  private readonly listed = new Map<string, BlockedAttempt>()
  private more = 0

  add(attempt: Attempt): void {
    const key = JSON.stringify([attempt.kind, attempt.target, attempt.detail, attempt.program])
    const same = this.listed.get(key)
    if (same != null) same.times++
    else if (this.listed.size < MOST_LISTED) this.listed.set(key, { ...attempt, times: 1 })
    else this.more++
  }

  result(): Pick<RunSpaceResult, 'blocked' | 'moreBlocked'> {
    return { blocked: [...this.listed.values()].sort((a, b) => a.at.localeCompare(b.at)), moreBlocked: this.more }
  }
}

/** A folder can have a name like "[old] app", which would otherwise be read as a pattern. */
const literally = (path: string): { path: string; literal: true } => ({ path, literal: true })

/** Where sandbox-runtime keeps its own programs. The installed app has them outside its archive, or they couldn't start. */
function helperFolder(): string {
  const main = createRequire(import.meta.url).resolve('@anthropic-ai/sandbox-runtime')
  const folder = join(dirname(main), '..', 'vendor').replace(/([\\/])app\.asar(?=[\\/])/, '$1app.asar.unpacked')
  return realpathSync.native(folder)
}

/** From "deny openat /etc/passwd" or "deny network-outbound example.com:80 (host is not on the allow list)". */
export function readAttempt(line: string, at: Date): Attempt {
  const [, what = '', rest = line] = /^deny (\S+) (.*)$/s.exec(line) ?? []
  const network = what.startsWith('network')
  const [, target = rest, reason] = (network ? /^(\S+)(?: \((.*)\))?$/.exec(rest) : null) ?? []
  return { at: at.toISOString(), kind: network ? 'network' : 'file', target, detail: network ? (reason ?? 'Not allowed') : 'Tried to change it' }
}
