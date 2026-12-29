import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'
import { promisify } from 'util'
import type Database from 'better-sqlite3'
import type { RunFile } from '../../shared/ipc-types'

const execFileAsync = promisify(execFile)

/** Where a run's copy of the project was, and where its kept work is opened. */
const folderOf = (projectPath: string, runId: string): string => join(projectPath, '.shopfloor', 'worktrees', runId)

function savedWork(db: Database.Database, runId: string): { status: string; branch: string } {
  const run = db.prepare('SELECT status, branch_name FROM runs WHERE id = ?').get(runId) as
    | { status: string; branch_name: string | null }
    | undefined
  if (run?.branch_name == null) throw new Error('This run has no saved work.')
  return { status: run.status, branch: run.branch_name }
}

/**
 * The last commit of a run's branch. A pushed branch is only kept on the remote,
 * and its local copy may be deleted at any moment, so its name can't be relied on.
 */
async function lastCommitOf(projectPath: string, branch: string): Promise<string> {
  const commitOf = async (ref: string): Promise<string> =>
    (await execFileAsync('git', ['-C', projectPath, 'rev-parse', '--verify', '--quiet', ref])).stdout.trim()
  return commitOf(`refs/heads/${branch}`).catch(() => commitOf(`refs/remotes/origin/${branch}`))
}

/** The last commit of a run's saved work. */
export const runCommit = async (db: Database.Database, projectPath: string, runId: string): Promise<string> =>
  lastCommitOf(projectPath, savedWork(db, runId).branch)

/** The files that the branch of a run adds, changes or deletes. None once the project has the work. */
export async function listRunFiles(db: Database.Database, projectPath: string, runId: string): Promise<RunFile[]> {
  const commit = await runCommit(db, projectPath, runId)
  // Three dots: compared with where the branch started, not with later work.
  const diff = async (format: string): Promise<string[]> => {
    const { stdout } = await execFileAsync('git', ['-C', projectPath, 'diff', '--no-renames', '-z', format, `HEAD...${commit}`], {
      maxBuffer: 64 * 1024 * 1024
    })
    return stdout.split('\0').filter((part) => part !== '')
  }
  const statuses = await diff('--name-status') // status, path, status, path ...
  const noLines = new Set((await diff('--numstat')).filter((line) => line.startsWith('0\t0\t')).map((line) => line.slice(4)))

  const files: RunFile[] = []
  for (let i = 0; i + 1 < statuses.length; i += 2) {
    const path = statuses[i + 1]
    const change = statuses[i] === 'A' ? 'added' : statuses[i] === 'D' ? 'deleted' : 'changed'
    files.push({ path, change, empty: change === 'added' && noLines.has(path) })
  }
  return files
}

/** Puts the saved work of a run, finished or not, into a folder again, and returns that folder. */
export async function checkOutRunWork(db: Database.Database, projectPath: string, runId: string): Promise<string> {
  const { branch } = savedWork(db, runId)
  const folder = folderOf(projectPath, runId)
  if (!existsSync(folder)) {
    // Git may still list a folder that was deleted by hand.
    await execFileAsync('git', ['-C', projectPath, 'worktree', 'prune'])
    // For a branch that is only on the remote, git makes the local one again.
    await execFileAsync('git', ['-C', projectPath, 'worktree', 'add', folder, branch])
  }
  return folder
}

/** Deletes the kept work of a run for good: its branch, and its folder if it was opened. */
export async function deleteUnfinishedWork(db: Database.Database, projectPath: string, runId: string): Promise<void> {
  const { status, branch } = savedWork(db, runId)
  if (status !== 'failed') throw new Error('This run finished, so its work is kept.')
  const folder = folderOf(projectPath, runId)
  if (existsSync(folder)) {
    await execFileAsync('git', ['-C', projectPath, 'worktree', 'remove', '--force', folder])
  }
  await execFileAsync('git', ['-C', projectPath, 'worktree', 'prune'])
  await execFileAsync('git', ['-C', projectPath, 'branch', '-D', branch])
  db.prepare('UPDATE runs SET branch_name = NULL WHERE id = ?').run(runId)
}
