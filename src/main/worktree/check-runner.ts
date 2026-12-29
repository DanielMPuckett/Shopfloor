import { mkdirSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import type Database from 'better-sqlite3'
import { createWorktree } from './manager'
import { killTree, spawnTree } from '../process-tree'
import { getDatabase } from '../db/database'
import { ensureProjectRow } from '../db/project-row'
import { resolveScoped } from '../files/file-service'
import { withNode } from './check-node'
import type { ShopfloorConfig } from '../../shared/pipeline-types'

// ---------------------------------------------------------------------------
// M6-10 — the shared "run a command for real inside a disposable worktree"
// primitive, deliberately placed here (worktree/, not courses/) since both
// of this phase's consumers reuse it: the course-authoring code-task
// execution service (`src/main/courses/code-task-execution-service.ts`) and
// `run-exercise.ts` (the check of an optional exercise). Neither
// "belongs" to the other, so the shared mechanics live next to
// `worktree/manager.ts` itself rather than inside either feature folder.
// ---------------------------------------------------------------------------

/** A minimal, valid `ShopfloorConfig` — `createWorktree` needs one, but a
 *  one-off check run has no pipelines/gates/improvement-loop of its own. */
export const MINIMAL_CHECK_CONFIG: ShopfloorConfig = {
  version: 1,
  project: { name: 'code-task-execution', max_worktrees: 1, output: { mode: 'local' } },
  pipelines: { default: { steps: [] } },
  environment: { ports: [] },
  improvement_loop: { dimensions: [], triggers: {} }
}

export interface ExecutionFile {
  /** Forward-slash, worktree-root-relative. */
  path: string
  content: string
}

export interface CheckRunResult {
  passed: boolean
  output: string
}

const projectDbCache = new Map<string, Database.Database>()

/** Opens (or returns a cached) per-project `state.db`, same convention as
 *  `ipc/handlers.ts`'s `getOrOpenProjectDb` — a separate cache since this
 *  module has no access to that one (handlers.ts's is module-private). */
export function openProjectDb(projectPath: string): Database.Database {
  if (!projectDbCache.has(projectPath)) {
    const shopfloorDir = join(projectPath, '.shopfloor')
    mkdirSync(shopfloorDir, { recursive: true })
    projectDbCache.set(projectPath, getDatabase(join(shopfloorDir, 'state.db'), 'project'))
  }
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  return projectDbCache.get(projectPath)!
}

/**
 * Runs `runCommand` for real inside a disposable worktree seeded with
 * `files`, against the given registered project (`projectId`/`projectPath`
 * — the caller resolves what "project" means: a course's disposable sandbox
 * project, a learner's real project, or the project of a run's exercise).
 * Follows `runner.ts`'s run-shell step convention exactly: success = exit
 * code 0. The worktree is always cleaned up before returning — disposable
 * per grill decision #29/#32 — on pass, fail, or spawn error alike.
 */
export async function runCheckInWorktree(
  projectDb: Database.Database,
  projectId: string,
  projectPath: string,
  runCommand: string,
  files: ExecutionFile[],
  { timeoutMs, env }: { timeoutMs?: number; env?: Record<string, string> } = {}
): Promise<CheckRunResult> {
  const runId = crypto.randomUUID()
  const taskId = crypto.randomUUID()
  const now = Date.now()

  // `worktree_sessions` (and the `runs`/`tasks` rows it FKs to) live in the
  // PER-PROJECT db — createWorktree is reused completely unmodified, so it
  // needs the same minimal rows any real pipeline run would already have
  // created for it.
  ensureProjectRow(projectDb, { id: projectId, name: projectId, path: projectPath })
  projectDb
    .prepare(
      `INSERT INTO tasks (id, project_id, title, status, created_at, updated_at, is_evaluation)
       VALUES (?, ?, 'Code task execution', 'running', ?, ?, 1)`
    )
    .run(taskId, projectId, now, now)
  projectDb
    .prepare(`INSERT INTO runs (id, task_id, status, started_at) VALUES (?, ?, 'running', ?)`)
    .run(runId, taskId, now)

  const handle = await createWorktree({
    db: projectDb,
    projectPath,
    projectId,
    runId,
    config: MINIMAL_CHECK_CONFIG
  })

  try {
    // Always ensure the worktree directory itself exists before spawning
    // `runCommand` in it — in production `git worktree add` already created
    // it, but a test double (or an empty `files` list with no sub-path to
    // mkdir through) must not leave `cwd` pointing at a directory that was
    // never actually created.
    mkdirSync(handle.path, { recursive: true })
    for (const file of files) {
      const absPath = resolveScoped(handle.path, file.path)
      mkdirSync(dirname(absPath), { recursive: true })
      writeFileSync(absPath, file.content, 'utf8')
    }

    const result = await new Promise<CheckRunResult>((resolve) => {
      let output = ''
      let settled = false
      const finish = (r: CheckRunResult): void => {
        if (settled) return
        settled = true
        resolve(r)
      }
      try {
        const child = spawnTree(runCommand, [], { shell: true, cwd: handle.path, env: withNode({ ...process.env, ...env }) })
        if (timeoutMs != null) {
          const timer = setTimeout(() => {
            output += `\nStopped after ${timeoutMs / 1000} seconds without an answer.`
            killTree(child)
          }, timeoutMs)
          child.once('close', () => clearTimeout(timer))
        }
        child.stdout?.on('data', (d: Buffer) => {
          output += d.toString()
        })
        child.stderr?.on('data', (d: Buffer) => {
          output += d.toString()
        })
        child.on('close', (code) => finish({ passed: code === 0, output }))
        child.on('error', (err) => finish({ passed: false, output: `${output}\n${err.message}` }))
      } catch (err) {
        finish({ passed: false, output: (err as Error).message })
      }
    })

    projectDb
      .prepare(`UPDATE runs SET status = ?, completed_at = ? WHERE id = ?`)
      .run(result.passed ? 'success' : 'failed', Date.now(), runId)

    return result
  } finally {
    await handle.cleanup()
  }
}
