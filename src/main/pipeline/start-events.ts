import { execFile } from 'child_process'
import { relative, sep } from 'path'
import { promisify } from 'util'
import type Database from 'better-sqlite3'
import type { FSWatcher } from 'chokidar'
import type { EntryPoint } from '../../shared/pipeline-types'
import { fileMatcher } from '../../shared/automatic-start'
import type { StoredLaunchParams } from './run-concurrency-service'

// ---------------------------------------------------------------------------
// Notices the events that can start a pipeline: a new commit, a changed file
// and a finished run. automatic-starts.ts asks at every check what is due.
// Only what happens while Shopfloor is open counts.
// ---------------------------------------------------------------------------

/** Changes that follow each other this closely are one event. */
const QUIET_MS = 3_000
/** Someone who never stops typing still gets a run now and then. */
const LONGEST_WAIT_MS = 60_000
/** A run's last changes are noticed a little after it ended. */
const AFTERMATH_MS = 10_000
/** How often in a row a start may follow from changes made during its own run. */
const MAX_OWN_STARTS = 3
/** `shopfloor.yaml` changes when a person edits a pipeline, which is no reason to run it. */
const IGNORED = new Set(['.git', 'node_modules', '.shopfloor', 'shopfloor.yaml'])

const execFileAsync = promisify(execFile)
const git = async (path: string, ...args: string[]): Promise<string> =>
  (await execFileAsync('git', ['-C', path, ...args])).stdout.trim()

export interface EventStart {
  key: string
  pipelineName: string
  entry: EntryPoint
}

/** Something happened, and its pipeline should start. */
export interface DueEvent {
  key: string
  /** In words, to follow "Started by". */
  by: string
  /** The automatic starts that led to this one. */
  chain: string[]
  uncommitted?: boolean
}

export interface BlockedEvent {
  key: string
  problem: string
}

interface Pending {
  firstAt: number
  lastAt: number
  /** It happened while a run was going that this same start had led to. */
  own: boolean
  files: Set<string>
  commit?: string
}

interface ProjectState {
  /** The commit each branch was last seen at. */
  commits: Map<string, string>
  branch: string | null
  finishedUntil: number
  watcher?: Watcher
}

export class StartEvents {
  private readonly projects = new Map<string, ProjectState>()
  private readonly pending = new Map<string, Pending>()
  private readonly ownStarts = new Map<string, number>()

  /** Forgets a project, so that what happens from now on doesn't count until it is looked at again. */
  forget(projectId: string): void {
    void this.projects.get(projectId)?.watcher?.close()
    this.projects.delete(projectId)
    for (const key of this.pending.keys()) if (key.startsWith(`${projectId}/`)) this.pending.delete(key)
  }

  forgetAll(): void {
    for (const id of [...this.projects.keys()]) this.forget(id)
  }

  /** The person has seen that this start was held back, and lets it go on. */
  allow(key: string): void {
    this.ownStarts.delete(key)
  }

  async due(
    project: { id: string; path: string },
    db: Database.Database,
    starts: EventStart[],
    now: number
  ): Promise<Array<DueEvent | BlockedEvent>> {
    let state = this.projects.get(project.id)
    if (starts.length === 0) {
      if (state != null) this.forget(project.id)
      return []
    }
    const keys = new Set(starts.map((s) => s.key))
    for (const key of this.pending.keys()) {
      if (key.startsWith(`${project.id}/`) && !keys.has(key)) this.pending.delete(key)
    }
    if (state == null) {
      state = { commits: new Map(), branch: null, finishedUntil: now }
      this.projects.set(project.id, state)
    }

    const found: Array<DueEvent | BlockedEvent> = this.finishedRuns(db, state, starts)
    const commit = await newCommit(project.path, state)
    if (commit != null) {
      for (const { key, entry } of starts) if (entry.event === 'commit') this.note(db, key, now, { commit })
    }
    found.push(...this.watch(project, state, starts, db))

    for (const { key, entry } of starts) {
      const pending = this.pending.get(key)
      if (pending == null || (now - pending.lastAt < QUIET_MS && now - pending.firstAt < LONGEST_WAIT_MS)) continue
      this.pending.delete(key)
      let by: string
      if (entry.event === 'file') {
        const files = await withoutIgnored(project.path, [...pending.files])
        if (files.length === 0) continue
        by = `a change to ${files.length === 1 ? files[0] : `${files[0]} and ${files.length - 1} more`}`
      } else {
        by = `a new commit, ${pending.commit ?? ''}`
      }
      const inARow = pending.own ? (this.ownStarts.get(key) ?? 0) + 1 : 0
      this.ownStarts.set(key, inARow)
      if (inARow > MAX_OWN_STARTS) {
        found.push({
          key,
          problem: `Not started again. Its own runs seem to set it off: ${MAX_OWN_STARTS} times in a row, ${entry.event === 'file' ? 'a file changed' : 'a commit was made'} during one.`
        })
      } else {
        found.push({ key, by, chain: [], ...(entry.event === 'file' ? { uncommitted: true } : {}) })
      }
    }
    return found
  }

  private note(db: Database.Database, key: string, now: number, what: { commit?: string; file?: string }): void {
    const pending = this.pending.get(key) ?? { firstAt: now, lastAt: now, own: false, files: new Set<string>() }
    pending.lastAt = now
    pending.own ||= isOwn(db, key, now)
    if (what.commit != null) pending.commit = what.commit
    if (what.file != null) pending.files.add(what.file)
    this.pending.set(key, pending)
  }

  private finishedRuns(db: Database.Database, state: ProjectState, starts: EventStart[]): DueEvent[] {
    // A stopped run did not finish: a person ended it.
    const runs = db
      .prepare(
        `SELECT r.pipeline_name, r.status, r.launch_params, r.completed_at, t.title
         FROM runs r JOIN tasks t ON t.id = r.task_id
         WHERE r.completed_at > ? AND r.status IN ('success', 'failed') AND r.stopped = 0 AND t.is_evaluation = 0
         ORDER BY r.completed_at DESC`
      )
      .all(state.finishedUntil) as Array<{
      pipeline_name: string | null
      status: string
      launch_params: string | null
      completed_at: number
      title: string
    }>
    if (runs.length === 0) return []
    state.finishedUntil = runs[0].completed_at

    return starts.flatMap(({ key, pipelineName, entry }): DueEvent[] => {
      if (entry.event !== 'run') return []
      const run = runs.find(
        (r) =>
          r.pipeline_name !== pipelineName &&
          (entry.pipeline == null || r.pipeline_name === entry.pipeline) &&
          (entry.result == null || r.status === entry.result) &&
          !chainOf(r.launch_params).includes(key)
      )
      if (run == null) return []
      const how = run.status === 'success' ? 'finished' : 'failed'
      return [{ key, by: `the pipeline ${run.pipeline_name ?? ''}, which ${how}: ${run.title}`, chain: chainOf(run.launch_params) }]
    })
  }

  /** Watches the project's files while some start needs it. */
  private watch(
    project: { id: string; path: string },
    state: ProjectState,
    starts: EventStart[],
    db: Database.Database
  ): BlockedEvent[] {
    const forFiles = starts.filter((s) => s.entry.event === 'file')
    if (forFiles.length === 0) {
      void state.watcher?.close()
      state.watcher = undefined
      return []
    }
    state.watcher ??= new Watcher(project.path)
    const matchers = forFiles.map(({ key, entry }) => ({ key, matches: fileMatcher(entry.files) }))
    state.watcher.onChange = (file) => {
      for (const { key, matches } of matchers) if (matches(file)) this.note(db, key, Date.now(), { file })
    }
    const { problem } = state.watcher
    if (problem == null) return []
    // Said once; the next check tries again with a new watcher.
    void state.watcher.close()
    state.watcher = undefined
    return forFiles.map(({ key }) => ({ key, problem: `The project's files could not be watched. ${problem}` }))
  }
}

class Watcher {
  onChange: (file: string) => void = () => undefined
  problem: string | null = null
  private watcher: FSWatcher | undefined
  private closed = false

  constructor(root: string) {
    // chokidar is ESM-only and this process is CJS, see files/file-service.ts.
    void import('chokidar')
      .then(({ watch }) => {
        if (this.closed) return
        const nameOf = (path: string): string => relative(root, path).split(sep).join('/')
        this.watcher = watch(root, {
          ignoreInitial: true,
          ignored: (path) => nameOf(path).split('/').some((part) => IGNORED.has(part))
        })
        this.watcher.on('all', (event, path) => {
          if (event === 'add' || event === 'change' || event === 'unlink') this.onChange(nameOf(path))
        })
        this.watcher.on('error', (err) => this.fail(err))
      })
      .catch((err: unknown) => this.fail(err))
  }

  async close(): Promise<void> {
    this.closed = true
    await this.watcher?.close()
  }

  private fail(err: unknown): void {
    this.problem = err instanceof Error ? err.message : String(err)
  }
}

/** The commit made since the last look, as "1a2b3c4 Its message". */
async function newCommit(path: string, state: ProjectState): Promise<string | null> {
  try {
    const branch = await git(path, 'symbolic-ref', '-q', 'HEAD')
    const commit = await git(path, 'rev-parse', 'HEAD')
    const before = state.commits.get(branch)
    const sameBranch = state.branch === branch
    state.commits.set(branch, commit)
    state.branch = branch
    // Going to another branch, or back to an older commit, makes no new one.
    if (!sameBranch || before == null || before === commit) return null
    if (await isAncestor(path, commit, before)) return null
    return await git(path, 'log', '-1', '--format=%h %s')
  } catch {
    // No git, no commit yet, or in the middle of a rebase.
    return null
  }
}

async function isAncestor(path: string, commit: string, of: string): Promise<boolean> {
  return git(path, 'merge-base', '--is-ancestor', commit, of).then(() => true, () => false)
}

/** Leaves out what git ignores, such as the output of a build. */
async function withoutIgnored(path: string, files: string[]): Promise<string[]> {
  // Enough to name them. More than this is never only ignored files by chance.
  const asked = files.slice(0, 200)
  try {
    const ignored = new Set((await git(path, '-c', 'core.quotePath=false', 'check-ignore', '--', ...asked)).split('\n'))
    return files.filter((file) => !ignored.has(file))
  } catch {
    // git says "none of them" this way too.
    return files
  }
}

function chainOf(launchParams: string | null): string[] {
  try {
    return (JSON.parse(launchParams ?? '{}') as StoredLaunchParams).startChain ?? []
  } catch {
    return []
  }
}

/** Whether a run that this start led to is going, or only just ended. */
function isOwn(db: Database.Database, key: string, now: number): boolean {
  const runs = db
    .prepare("SELECT launch_params FROM runs WHERE status IN ('pending', 'running') OR completed_at > ?")
    .all(now - AFTERMATH_MS) as Array<{ launch_params: string | null }>
  return runs.some((run) => chainOf(run.launch_params).includes(key))
}
