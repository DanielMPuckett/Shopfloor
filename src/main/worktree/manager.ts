import { execFile } from 'child_process'
import { promisify } from 'util'
import { join } from 'path'
import type Database from 'better-sqlite3'
import type { WorktreeSession } from '../../shared/ipc-types'
import type { ShopfloorConfig } from '../../shared/pipeline-types'
import { assignPorts } from './port-assigner'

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
}

export interface WorktreeHandle {
  session: WorktreeSession
  path: string
  branch: string
  cleanup(): Promise<void>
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

export async function createWorktree(opts: WorktreeOptions): Promise<WorktreeHandle> {
  const { db, projectPath, projectId, runId, config } = opts

  // 1. Derive names — worktree path is <projectDir>/.shopfloor/worktrees/<runId>/
  const branchName = `shopfloor/run-${runId.slice(0, 8)}`
  const worktreePath = join(projectPath, '.shopfloor', 'worktrees', runId)

  // 2. Create the git worktree
  await execFileAsync('git', ['-C', projectPath, 'worktree', 'add', worktreePath, '-b', branchName])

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

  // 6. Build SHOPFLOOR_PORT_* env vars for lifecycle scripts
  const portEnv: Record<string, string> = {}
  for (const [name, port] of Object.entries(portAssignments)) {
    portEnv[`SHOPFLOOR_PORT_${name.toUpperCase()}`] = String(port)
  }

  // 7. Run setup script (if configured for this platform)
  const setupScript =
    process.platform === 'win32'
      ? config.environment?.setup?.windows
      : config.environment?.setup?.unix

  if (setupScript) {
    await execFileAsync(setupScript, [], { cwd: worktreePath, env: { ...process.env, ...portEnv } })
  }

  // 8. Build the handle with cleanup (teardown runs before worktree removal)
  const cleanup = async (): Promise<void> => {
    // Run teardown script first (if configured)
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

    await execFileAsync('git', [
      '-C',
      projectPath,
      'worktree',
      'remove',
      '--force',
      worktreePath
    ])
    await execFileAsync('git', ['-C', projectPath, 'branch', '-D', branchName])

    db.prepare(
      `UPDATE worktree_sessions SET status = 'completed', completed_at = ? WHERE id = ?`
    ).run(Date.now(), id)
  }

  return { session, path: worktreePath, branch: branchName, cleanup }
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
