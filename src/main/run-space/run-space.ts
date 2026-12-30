import { randomBytes } from 'crypto'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, statSync } from 'fs'
import { rm } from 'fs/promises'
import { tmpdir } from 'os'
import { delimiter, join, sep } from 'path'
import type { StdioOptions } from 'child_process'
import type { Readable } from 'stream'
import type { SandboxRuntimeConfig } from '@anthropic-ai/sandbox-runtime'
import type { BlockedAttempt, RunSpaceLimits, RunSpaceResult, StoppedBy } from '../../shared/run-space'
import { killTree, spawnTree } from '../process-tree'
import { helperFolder } from './helpers'
import { limitFolders, lockedPaths } from './limits'
import { spaceSystem, type Attempt, type Wrapped } from './system'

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
  const system = await spaceSystem()
  const problem = await system.problem()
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
  const writable = [...(system.ownHome == null ? [home, temp] : []), ...folders.write]
  const visible = [...system.programFolders(process.env), helpers, sockets, ...system.readable(folders.read, writable)]
  const locked = (await system.lock?.(lockedPaths(cwd), [...visible, ...writable])) ?? lockedPaths(cwd)
  const tidyUp = await system.prepare?.({ cwd, visible, writable, locked })
  const walls: SandboxRuntimeConfig = {
    ...system.settings?.(helpers),
    network: { allowedDomains: limits.network, deniedDomains: [], strictAllowlist: true },
    filesystem: {
      denyRead: system.hidden,
      allowRead: visible.map(literally),
      allowWrite: writable.map(literally),
      denyWrite: locked.map(literally)
    },
    seccomp: { applyPath: join(helpers, 'seccomp', process.arch, 'apply-seccomp') },
    javaAgentJarPath: join(helpers, 'java-proxy-agent', 'srt-proxy-agent.jar')
  }

  const record = new AttemptRecord()
  // Its own reports about files aren't needed beside the watch, and would hide calls from it
  try {
    await SandboxManager.initialize(walls)
    const store = SandboxManager.getSandboxViolationStore()
    const fromProxy: Attempt[] = []
    let known = store.getTotalCount()
    const unsubscribe = store.subscribe((all) => {
      const more = store.getTotalCount() - known
      known += more
      if (more > 0) fromProxy.push(...all.slice(-more).map(({ line, timestamp }) => readRefusal(line, timestamp)))
    })
    const wrap = (line: string): Promise<Wrapped> => SandboxManager.wrapWithSandboxArgv(line, undefined, undefined, signal, cwd, { commandId: randomBytes(16).toString('base64url') })
    const ownHome = system.ownHome?.(command, env, { text: input, folder: sockets })
    const wrapped = await wrap(ownHome?.command ?? command)
    const passedOn = Object.fromEntries(Object.entries(process.env).filter(([name]) => PASSED_ON.test(name)))
    // Without folders it can't see, or each command would look there first
    const path = (process.env['PATH'] ?? '').split(delimiter).filter((folder) => [...visible, ...writable].some((seen) => folder === seen || folder.startsWith(seen + sep))).join(delimiter)
    const options = { cwd, env: ownHome != null ? wrapped.env : { ...passedOn, PATH: path, HOME: home, ...env }, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] as StdioOptions }
    const watch = await system.watch(wrapped, { cwd, visible, writable, locked }, (attempt) => record.add(attempt))
    const { program, args } = system.start(wrapped)
    const child = spawnTree(program, args, options)
    watch.attach(child.stdio[3] as Readable | null)
    child.once('exit', () => watch.ended?.())
    // A command that doesn't read its input closes it
    child.stdin?.on('error', () => undefined).end(input)
    let firstErrors = ''
    for (const from of ['stdout', 'stderr'] as const) child[from]?.setEncoding('utf8').on('data', (text: string) => {
      if (from === 'stderr' && firstErrors.length < 2000) firstErrors += text
      onOutput(text, from)
    })

    const began = performance.now()
    let stoppedBy: StoppedBy | undefined
    let peakMemoryMb = 0
    const endAll = watch.follow(child.pid ?? 0, (mb) => {
      peakMemoryMb = Math.max(peakMemoryMb, mb)
      if (peakMemoryMb > limits.memory_mb) stop('memory')
    })
    const stop = (by: StoppedBy): void => {
      stoppedBy ??= by
      killTree(child)
      void endAll()
    }
    const onAbort = (): void => stop('person')
    signal?.addEventListener('abort', onAbort, { once: true })
    if (signal?.aborted === true) onAbort()
    const timer = setTimeout(() => stop('time'), limits.minutes * 60_000)
    let exitCode: number | null
    try {
      exitCode = await new Promise((resolve, reject) => {
        child.once('error', reject)
        child.once('close', resolve)
      })
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      await endAll()
      await watch.finish()
    }
    const notStarted = exitCode !== 0 && stoppedBy == null ? system.startProblem(firstErrors) : null
    if (notStarted != null) throw new Error(notStarted)
    const seconds = Math.round((performance.now() - began) / 100) / 10
    unsubscribe()
    if (ownHome != null) {
      const { argv, env } = await wrap(ownHome.tidy)
      await new Promise((resolve) => spawnTree(argv[0], argv.slice(1), { cwd, env, stdio: 'ignore' }).once('error', resolve).once('close', resolve))
    }
    for (const attempt of fromProxy) record.add({ ...attempt, program: watch.programAt(attempt.at) })
    return { exitCode: stoppedBy != null ? null : exitCode, ...(stoppedBy != null ? { stoppedBy } : {}), ...record.result(), gaps: system.gaps, seconds, peakMemoryMb: Math.round(peakMemoryMb) }
  } finally {
    SandboxManager.cleanupAfterCommand()
    await SandboxManager.reset()
    tidyUp?.()
  }
}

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

/** From "deny network-outbound example.com:80 (host is not on the allow list)", as the proxy says it. */
export function readRefusal(line: string, at: Date): Attempt {
  const [, target = line, detail = 'Not allowed'] = /^deny \S+ (\S+)(?: \((.*)\))?$/s.exec(line) ?? []
  return { at: at.toISOString(), kind: 'network', target, detail }
}
