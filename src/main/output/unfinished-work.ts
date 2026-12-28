import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'
import { promisify } from 'util'
import type Database from 'better-sqlite3'

const execFileAsync = promisify(execFile)

/** Where a run's copy of the project was, and where its kept work is opened. */
const folderOf = (projectPath: string, runId: string): string => join(projectPath, '.shopfloor', 'worktrees', runId)

function keptBranch(db: Database.Database, runId: string): string {
  const run = db.prepare('SELECT status, branch_name FROM runs WHERE id = ?').get(runId) as
    | { status: string; branch_name: string | null }
    | undefined
  if (run?.status !== 'failed' || run.branch_name == null) throw new Error('This run has no unfinished work.')
  return run.branch_name
}

/** Puts the kept work of a run into a folder again, and returns that folder. */
export async function checkOutUnfinishedWork(db: Database.Database, projectPath: string, runId: string): Promise<string> {
  const branch = keptBranch(db, runId)
  const folder = folderOf(projectPath, runId)
  if (!existsSync(folder)) {
    // Git may still list a folder that was deleted by hand.
    await execFileAsync('git', ['-C', projectPath, 'worktree', 'prune'])
    await execFileAsync('git', ['-C', projectPath, 'worktree', 'add', folder, branch])
  }
  return folder
}

/** Deletes the kept work of a run for good: its branch, and its folder if it was opened. */
export async function deleteUnfinishedWork(db: Database.Database, projectPath: string, runId: string): Promise<void> {
  const branch = keptBranch(db, runId)
  const folder = folderOf(projectPath, runId)
  if (existsSync(folder)) {
    await execFileAsync('git', ['-C', projectPath, 'worktree', 'remove', '--force', folder])
  }
  await execFileAsync('git', ['-C', projectPath, 'worktree', 'prune'])
  await execFileAsync('git', ['-C', projectPath, 'branch', '-D', branch])
  db.prepare('UPDATE runs SET branch_name = NULL WHERE id = ?').run(runId)
}
