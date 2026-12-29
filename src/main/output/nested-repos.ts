import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { readdir } from 'fs/promises'
import { join } from 'path'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

/**
 * The Git repositories inside a run's folder, such as a submodule or one that a
 * step cloned or made, whose work exists nowhere else: commits that no remote
 * has, or changes that aren't committed. The run's own branch never holds that
 * work, at most a pointer to it. Paths are relative and use forward slashes.
 */
export async function findNestedWork(worktreePath: string, baseCommit: string): Promise<string[]> {
  const repos = await findNestedRepos(worktreePath, '')
  if (repos.length === 0) return []
  const submodules = await submoduleCommits(worktreePath, baseCommit)
  const hasWork = await Promise.all(repos.map((repo) => holdsOwnWork(join(worktreePath, repo), submodules.get(repo))))
  return repos.filter((_, i) => hasWork[i]).sort()
}

async function findNestedRepos(root: string, folder: string): Promise<string[]> {
  const entries = await readdir(join(root, folder), { withFileTypes: true })
  const inside = await Promise.all(
    entries
      // Installed packages are not work, and there can be tens of thousands of folders.
      .filter((e) => e.isDirectory() && e.name !== '.git' && e.name !== 'node_modules')
      .map((e) => findNestedRepos(root, folder === '' ? e.name : `${folder}/${e.name}`))
  )
  // A submodule has a file named .git, any other repository a folder.
  const isRepo = folder !== '' && existsSync(join(root, folder, '.git'))
  return [...(isRepo ? [folder] : []), ...inside.flat()]
}

/** The commit that the project asked for in each of its submodules when the run started, by path. */
async function submoduleCommits(worktreePath: string, baseCommit: string): Promise<Map<string, string>> {
  const tree = await git(worktreePath, 'ls-tree', '-r', '-z', baseCommit)
  return new Map(
    tree.split('\0').flatMap((line) => {
      const match = /^160000 commit (\S+)\t(.+)$/s.exec(line)
      return match != null ? [[match[2], match[1]] as const] : []
    })
  )
}

async function git(folder: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', folder, ...args], { maxBuffer: 64 * 1024 * 1024 })
  return stdout.trim()
}

async function holdsOwnWork(repo: string, submoduleCommit: string | undefined): Promise<boolean> {
  try {
    // HEAD also covers commits that are on no branch. It doesn't exist before the first commit.
    const head = await git(repo, 'rev-parse', '--verify', '--quiet', 'HEAD').catch(() => '')
    if (head !== '') {
      // Where the repository was cloned from has these. A clone of one commit
      // or tag has no remote branch that says so.
      const cloned = /(\S+) clone: [^\n]*$/.exec(await git(repo, 'log', '--walk-reflogs', '--format=%H %gs', 'HEAD', '--'))?.[1]
      const known = [cloned, submoduleCommit].filter((commit) => commit != null)
      const own = await git(repo, 'rev-list', '--max-count=1', '--ignore-missing', head, '--branches', '--not', '--remotes', ...known)
      if (own !== '') return true
    }
    // In a repository that was cloned as a tool, new files are mostly what building it left behind.
    const status = submoduleCommit != null || head === '' ? ['status', '--porcelain'] : ['status', '--porcelain', '--untracked-files=no']
    return (await git(repo, ...status)) !== ''
  } catch {
    // Can't tell: a folder too many is harmless, deleted work is not.
    return true
  }
}
