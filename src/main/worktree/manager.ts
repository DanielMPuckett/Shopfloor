import { execFile } from 'child_process'
import { copyFile, mkdtemp, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { promisify } from 'util'
import { join, resolve } from 'path'
import type Database from 'better-sqlite3'
import type { WorktreeSession } from '../../shared/ipc-types'
import type { ShopfloorConfig } from '../../shared/pipeline-types'
import { assignPorts } from './port-assigner'
import { dbPathForWorktree, DB_PATH_ENV_VAR } from './env-conventions'
import { stopDevServer } from './dev-server'

const execFileAsync = promisify(execFile)

// ---------------------------------------------------------------------------
// Public interfaces
// ---------------------------------------------------------------------------

export interface WorktreeOptions {
  db: Database.Database
  projectPath: string
  projectId: string
  runId: string
  config: ShopfloorConfig
  /** Starts from the project's files as they are, not from the last commit. */
  uncommitted?: boolean
}

export interface WorktreeHandle {
  session: WorktreeSession
  path: string
  branch: string
  /** The commit the run started from. */
  baseCommit: string
  /**
   * Stops the run's dev server, runs the teardown script and removes the
   * worktree and its branch. `keep` preserves work that exists nowhere else:
   * 'branch' keeps the branch, 'worktree' keeps both (uncommitted work).
   */
  cleanup(keep?: 'branch' | 'worktree'): Promise<void>
}

// ---------------------------------------------------------------------------
// Row type returned by better-sqlite3
// ---------------------------------------------------------------------------

interface WorktreeSessionRow {
  id: string
  run_id: string
  project_id: string
  path: string
  branch: string
  port_assignments: string
  status: string
  started_at: number
  completed_at: number | null
}

function rowToSession(row: WorktreeSessionRow): WorktreeSession {
  return {
    id: row.id,
    runId: row.run_id,
    projectId: row.project_id,
    path: row.path,
    branch: row.branch,
    portAssignments: JSON.parse(row.port_assignments) as Record<string, number>,
    status: row.status as WorktreeSession['status'],
    startedAt: row.started_at,
    completedAt: row.completed_at
  }
}

// ---------------------------------------------------------------------------
// createWorktree
// ---------------------------------------------------------------------------

/**
 * A commit with the project's files as they are now, on no branch. The
 * project's own staging area and history stay as they were.
 */
async function commitOfFiles(projectPath: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'shopfloor-index-'))
  try {
    const index = join(folder, 'index')
    const env = {
      ...process.env,
      GIT_INDEX_FILE: index,
      // The commit is Shopfloor's, and must not need a name in git's settings.
      GIT_AUTHOR_NAME: 'Shopfloor',
      GIT_AUTHOR_EMAIL: 'shopfloor@localhost',
      GIT_COMMITTER_NAME: 'Shopfloor',
      GIT_COMMITTER_EMAIL: 'shopfloor@localhost'
    }
    const git = async (...args: string[]): Promise<string> =>
      (await execFileAsync('git', ['-C', projectPath, ...args], { env, maxBuffer: 64 * 1024 * 1024 })).stdout.trim()
    // With a copy of the project's index, git only reads the files that changed.
    const { stdout: own } = await execFileAsync('git', ['-C', projectPath, 'rev-parse', '--git-path', 'index'])
    await copyFile(resolve(projectPath, own.trim()), index).catch(() => git('read-tree', 'HEAD'))
    await git('add', '-A')
    // Shopfloor's own folder, where git doesn't ignore it. Leaving it out of `add` fails where git does.
    await git('reset', '-q', '--', '.shopfloor')
    const tree = await git('write-tree')
    if (tree === (await git('rev-parse', 'HEAD^{tree}'))) return await git('rev-parse', 'HEAD')
    return await git('commit-tree', tree, '-p', 'HEAD', '-m', 'Files that were not committed yet')
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

export async function createWorktree(opts: WorktreeOptions): Promise<WorktreeHandle> {
  const { db, projectPath, projectId, runId, config } = opts

  // 1. Derive names — worktree path is <projectDir>/.shopfloor/worktrees/<runId>/
  const branchName = `shopfloor/run-${runId.slice(0, 8)}`
  const worktreePath = join(projectPath, '.shopfloor', 'worktrees', runId)

  // 2. Create the git worktree
  const start = opts.uncommitted === true ? [await commitOfFiles(projectPath)] : []
  await execFileAsync('git', ['-C', projectPath, 'worktree', 'add', worktreePath, '-b', branchName, ...start])

  const { stdout: baseCommit } = await execFileAsync('git', ['-C', worktreePath, 'rev-parse', 'HEAD'])

  // 3. Count existing active sessions to pick a sessionIndex for port assignment
  const activeCount = (
    db
      .prepare('SELECT COUNT(*) as cnt FROM worktree_sessions WHERE project_id = ? AND status = ?')
      .get(projectId, 'active') as { cnt: number }
  ).cnt

  // 4. Assign ports
  const portNames = (config.environment?.ports ?? []).map((p) => p.name)
  const portAssignments = assignPorts(portNames, 3100, activeCount)

  // 5. Insert DB row
  const id = crypto.randomUUID()
  const now = Date.now()

  db.prepare(
    `INSERT INTO worktree_sessions (id, run_id, project_id, path, branch, port_assignments, status, started_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`
  ).run(id, runId, projectId, worktreePath, branchName, JSON.stringify(portAssignments), now)

  const row = db
    .prepare('SELECT * FROM worktree_sessions WHERE id = ?')
    .get(id) as WorktreeSessionRow
  const session = rowToSession(row)

  // 6. Build SHOPFLOOR_PORT_* env vars for lifecycle scripts, plus
  // SHOPFLOOR_DB_PATH (env-conventions.ts) for a worktree-local DB file a
  // dev server (environment.start, M4-06) can use without contending with
  // the pipeline runner's own project-level `.shopfloor/state.db`.
  //
  // We don't pre-create the file here (no `touch`/mkdir of the .shopfloor
  // dir) — same lazy-create behavior `getDatabase` already has for the
  // project DB (it mkdirs the parent dir and better-sqlite3 creates the
  // file on first `new Database(path)` call). Whatever actually opens this
  // path — the dev server's own code, if it uses Shopfloor's sqlite helper —
  // creates it on first use; pre-creating it here would mean guessing
  // schema/seed behavior that belongs to whatever runs inside the worktree,
  // not to worktree setup itself.
  const portEnv: Record<string, string> = {}
  for (const [name, port] of Object.entries(portAssignments)) {
    portEnv[`SHOPFLOOR_PORT_${name.toUpperCase()}`] = String(port)
  }
  portEnv[DB_PATH_ENV_VAR] = dbPathForWorktree(worktreePath)

  // 7. Run setup script (if configured for this platform)
  const setupScript =
    process.platform === 'win32'
      ? config.environment?.setup?.windows
      : config.environment?.setup?.unix

  if (setupScript) {
    await execFileAsync(setupScript, [], { cwd: worktreePath, env: { ...process.env, ...portEnv } })
  }

  // 8. Build the handle with cleanup (teardown runs before worktree removal)
  const cleanup = async (keep?: 'branch' | 'worktree'): Promise<void> => {
    // Stop any dev server running for this worktree first. Chosen order:
    // dev-server stop before the teardown script, not after — so the
    // teardown script (e.g. a docker-compose down, a cleanup of files the
    // dev server had open) can assume the dev server has already shut down
    // cleanly, rather than possibly racing a process that's still exiting.
    // The alternative (teardown first) would let the dev server survive
    // slightly longer in case teardown needs to talk to it, but nothing in
    // `environment.teardown`'s existing contract assumes the dev server is
    // still up, so there's no actual use case motivating that order here.
    // No-op if no dev server was ever started for this worktree.
    stopDevServer(db, id)

    // Then run the teardown script (if configured)
    const teardownScript =
      process.platform === 'win32'
        ? config.environment?.teardown?.windows
        : config.environment?.teardown?.unix

    if (teardownScript) {
      try {
        await execFileAsync(teardownScript, [], { cwd: worktreePath, env: { ...process.env, ...portEnv } })
      } catch {
        // Non-fatal — teardown failure should not block worktree removal
      }
    }

    if (keep !== 'worktree') {
      await execFileAsync('git', [
        '-C',
        projectPath,
        'worktree',
        'remove',
        '--force',
        worktreePath
      ])
    }
    if (keep == null) {
      await execFileAsync('git', ['-C', projectPath, 'branch', '-D', branchName])
    }

    db.prepare(
      `UPDATE worktree_sessions SET status = 'completed', completed_at = ? WHERE id = ?`
    ).run(Date.now(), id)
  }

  return { session, path: worktreePath, branch: branchName, baseCommit: baseCommit.trim(), cleanup }
}

// ---------------------------------------------------------------------------
// listActiveSessions
// ---------------------------------------------------------------------------

export function listActiveSessions(db: Database.Database, projectId: string): WorktreeSession[] {
  const rows = db
    .prepare(
      `SELECT * FROM worktree_sessions WHERE project_id = ? AND status = 'active' ORDER BY started_at ASC`
    )
    .all(projectId) as WorktreeSessionRow[]
  return rows.map(rowToSession)
}

// ---------------------------------------------------------------------------
// getSessionForRun (M4-09) — the worktree-vs-main-checkout scoping lookup
// every other M4 component deferred to this ticket. A run has at most one
// worktree session row by construction (`createWorktree` inserts exactly
// one per run, keyed by that run's own id), so the most recently started row
// for this `run_id` is unambiguously the right one — `ORDER BY started_at
// DESC LIMIT 1` is defensive (e.g. a retried run), not expressing a real
// one-to-many relationship. Returns `null` when the run never created a
// worktree (no `createWorktree` call yet) or it's since been removed — the
// caller (RunCode.tsx) treats that as "no worktree for this run" rather than
// guessing a fallback path.
// ---------------------------------------------------------------------------

export function getSessionForRun(db: Database.Database, runId: string): WorktreeSession | null {
  const row = db
    .prepare(`SELECT * FROM worktree_sessions WHERE run_id = ? ORDER BY started_at DESC LIMIT 1`)
    .get(runId) as WorktreeSessionRow | undefined
  return row ? rowToSession(row) : null
}

// ---------------------------------------------------------------------------
// getWorktreeSessionById (QA fix round) — looks a worktree session up by its
// own id rather than by run id. Added for `dev-server:start`'s IPC handler:
// `startDevServer` needs this session's `path` (worktreePath) and
// `portAssignments` (to rebuild `baseEnv`'s SHOPFLOOR_PORT_* vars the same
// way `createWorktree` step 6 above does), and neither was ever persisted
// anywhere keyed for later re-derivation except this row itself.
// ---------------------------------------------------------------------------

export function getWorktreeSessionById(
  db: Database.Database,
  worktreeSessionId: string
): WorktreeSession | null {
  const row = db
    .prepare(`SELECT * FROM worktree_sessions WHERE id = ?`)
    .get(worktreeSessionId) as WorktreeSessionRow | undefined
  return row ? rowToSession(row) : null
}

// ---------------------------------------------------------------------------
// cleanupOrphanedSessions
// ---------------------------------------------------------------------------

export async function cleanupOrphanedSessions(
  db: Database.Database,
  projectPath: string
): Promise<void> {
  // Get the worktree list from git
  const { stdout } = await execFileAsync('git', [
    '-C',
    projectPath,
    'worktree',
    'list',
    '--porcelain'
  ])

  // Each worktree block starts with "worktree <path>"
  const existingPaths = new Set<string>()
  for (const line of stdout.split('\n')) {
    if (line.startsWith('worktree ')) {
      existingPaths.add(line.slice('worktree '.length).trim())
    }
  }

  // Find all active sessions in DB
  const activeSessions = db
    .prepare(`SELECT * FROM worktree_sessions WHERE status = 'active'`)
    .all() as WorktreeSessionRow[]

  const now = Date.now()
  for (const session of activeSessions) {
    if (!existingPaths.has(session.path)) {
      db.prepare(
        `UPDATE worktree_sessions SET status = 'failed', completed_at = ? WHERE id = ?`
      ).run(now, session.id)
    }
  }
}
