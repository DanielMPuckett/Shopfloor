import { existsSync } from 'fs'
import { join } from 'path'
import type Database from 'better-sqlite3'
import type { RunFile } from '../../shared/ipc-types'
import { recordRunMerge } from '../game/held-after-merge'
import { git } from '../git'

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
    (await git(projectPath, 'rev-parse', '--verify', '--quiet', ref)).trim()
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
    const stdout = await git(projectPath, 'diff', '--no-renames', '-z', format, `HEAD...${commit}`)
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
    await git(projectPath, 'worktree', 'prune')
    // For a branch that is only on the remote, git makes the local one again.
    await git(projectPath, 'worktree', 'add', folder, branch)
  }
  return folder
}

/** Deletes the kept work of a run for good: its branch, and its folder if it was opened. */
export async function deleteUnfinishedWork(db: Database.Database, projectPath: string, runId: string): Promise<void> {
  const { status, branch } = savedWork(db, runId)
  if (status !== 'failed') throw new Error('This run finished, so its work is kept.')
  const folder = folderOf(projectPath, runId)
  if (existsSync(folder)) {
    await git(projectPath, 'worktree', 'remove', '--force', folder)
  }
  await git(projectPath, 'worktree', 'prune')
  await git(projectPath, 'branch', '-D', branch)
  db.prepare('UPDATE runs SET branch_name = NULL WHERE id = ?').run(runId)
}

/**
 * Merges the work of a finished run into the branch that the project is on, and
 * returns that branch's name. Either all of it is added or nothing changes, and
 * files that the person has not committed yet are never touched.
 */
export async function addRunToProject(db: Database.Database, projectPath: string, runId: string): Promise<string> {
  const { status, branch } = savedWork(db, runId)
  if (status !== 'success') throw new Error('Only the work of a finished run can be added.')
  const current = (await git(projectPath, 'branch', '--show-current')).trim()
  if (current === '') throw new Error('Your project is not on a branch now, so the work would get lost. Switch to a branch first.')
  if (await isMerging(projectPath)) throw new Error('Your project is in the middle of another merge. Finish that one first.')

  const own = await uncommittedFiles(projectPath)
  const both = (await listRunFiles(db, projectPath, runId)).map((file) => file.path).filter((path) => own.has(path))
  if (both.length > 0) {
    throw new Error(`You changed ${listed(both)} too, and have not committed that yet. Commit or undo your change first.`)
  }

  const commit = await lastCommitOf(projectPath, branch)
  try {
    // The person's own git settings may ask for something else than a plain merge.
    await git(projectPath, 'merge', '--ff', '--no-squash', '--commit', '--no-edit', '--no-autostash', '-m', `Add ${branch}`, commit)
  } catch (err) {
    const conflicts = (await git(projectPath, 'diff', '--name-only', '--diff-filter=U', '-z')).split('\0').filter((path) => path !== '')
    if (await isMerging(projectPath)) await git(projectPath, 'merge', '--abort')
    if (conflicts.length > 0) {
      throw new Error(
        `Your project changed ${listed(conflicts)} in the same place since this run started, so nothing was added. Run the task again to start from your project as it is now.`
      )
    }
    const said = String((err as { stderr?: unknown }).stderr ?? '').trim()
    throw new Error(`Git could not add the work, so nothing changed. ${said !== '' ? said : String(err)}`)
  }
  // The run's own commit, because that is the one git names for each of its lines.
  recordRunMerge(db, runId, commit)
  return current
}

const isMerging = (projectPath: string): Promise<boolean> =>
  git(projectPath, 'rev-parse', '--verify', '--quiet', 'MERGE_HEAD').then(
    () => true,
    () => false
  )

/** Files that differ from the last commit, and new ones. */
async function uncommittedFiles(projectPath: string): Promise<Set<string>> {
  const stdout = await git(projectPath, 'status', '--porcelain', '--no-renames', '--untracked-files=all', '-z')
  return new Set(stdout.split('\0').map((entry) => entry.slice(3)))
}

const listed = (paths: string[]): string =>
  paths.length > 3 ? `${paths.slice(0, 3).join(', ')} and ${paths.length - 3} more` : paths.join(', ')
