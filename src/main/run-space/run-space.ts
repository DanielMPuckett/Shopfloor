import { randomBytes } from 'crypto'
import { existsSync, mkdirSync, mkdtempSync, realpathSync } from 'fs'
import { rm } from 'fs/promises'
import { createRequire } from 'module'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import type { SandboxRuntimeConfig } from '@anthropic-ai/sandbox-runtime'
import type { BlockedAttempt, RunSpaceLimits, RunSpaceResult } from '../../shared/run-space'
import { killTree, killTreeOnAbort, spawnTree } from '../process-tree'
import { limitFolders, lockedPaths } from './limits'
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

async function start({ command, limits, cwd, env = {}, onOutput, signal }: SpaceRun, own: string): Promise<RunSpaceResult> {
  const system = spaceSystem()
  const problem = system.problem()
  if (problem != null) throw new Error(problem)
  signal?.throwIfAborted()

  const [home, temp, sockets] = ['home', 'tmp', 'run'].map((name) => join(own, name))
  for (const folder of [home, temp, sockets]) mkdirSync(folder)
  const folders = limitFolders(limits, cwd)
  const gone = [...folders.read, ...folders.write].find((folder) => !existsSync(folder))
  if (gone != null) throw new Error(`${gone} is in the limits of the run space, but it doesn't exist.`)

  // It makes its sockets here, so that the rest of the temporary folder can stay hidden
  process.env['TMPDIR'] = sockets
  process.env['CLAUDE_CODE_TMPDIR'] = temp
  const { SandboxManager } = await import('@anthropic-ai/sandbox-runtime')
  const helpers = helperFolder()
  const walls: SandboxRuntimeConfig = {
    network: { allowedDomains: limits.network, deniedDomains: [], strictAllowlist: true },
    filesystem: {
      denyRead: ['/'],
      allowRead: [...system.programFolders(process.env), helpers, sockets, ...system.aroundWritable(folders.read, folders.write)].map(literally),
      allowWrite: [home, temp, ...folders.write].map(literally),
      denyWrite: lockedPaths(cwd).map(literally)
    },
    seccomp: { applyPath: join(helpers, 'seccomp', process.arch, 'apply-seccomp') },
    javaAgentJarPath: join(helpers, 'java-proxy-agent', 'srt-proxy-agent.jar')
  }

  const blocked: BlockedAttempt[] = []
  await SandboxManager.initialize(walls, undefined, true)
  try {
    const store = SandboxManager.getSandboxViolationStore()
    let known = store.getTotalCount()
    const unsubscribe = store.subscribe((all) => {
      const more = store.getTotalCount() - known
      known += more
      if (more > 0) blocked.push(...all.slice(-more).map(({ line, timestamp }) => readAttempt(line, timestamp)))
    })
    const wrapped = await SandboxManager.wrapWithSandbox(command, undefined, undefined, signal, { commandId: randomBytes(16).toString('base64url') })
    const passedOn = Object.fromEntries(Object.entries(process.env).filter(([name]) => PASSED_ON.test(name)))
    const child = spawnTree(wrapped, [], { shell: true, cwd, env: { ...passedOn, HOME: home, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    killTreeOnAbort(child, signal)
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
    return { exitCode: stoppedBy != null ? null : exitCode, ...(stoppedBy != null ? { stoppedBy } : {}), blocked, seconds, peakMemoryMb: Math.round(peakMemoryMb) }
  } finally {
    SandboxManager.cleanupAfterCommand()
    await SandboxManager.reset()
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
export function readAttempt(line: string, at: Date): BlockedAttempt {
  const [, what = '', rest = line] = /^deny (\S+) (.*)$/s.exec(line) ?? []
  const network = what.startsWith('network')
  const [, target = rest, reason] = (network ? /^(\S+)(?: \((.*)\))?$/.exec(rest) : null) ?? []
  return { at: at.toISOString(), kind: network ? 'network' : 'file', target, detail: network ? (reason ?? 'Not allowed') : 'Tried to change it' }
}
