import { execFile } from 'child_process'
import { writeFileSync } from 'fs'
import { join } from 'path'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

async function git(projectPath: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', projectPath, ...args])
  return stdout.trim()
}

/** Every run works on its own copy, made from a commit, so a new project needs a repository with one. */
export async function startRepository(projectPath: string, otherFiles: string[] = []): Promise<void> {
  // Shopfloor's own records and the copies that runs work on don't belong in the history.
  writeFileSync(join(projectPath, '.gitignore'), '.shopfloor/state.db*\n.shopfloor/worktrees/\n', 'utf8')
  await git(projectPath, 'init', '-q')
  // Without a name git refuses every commit, also those of runs. The person's own name is used when there is one.
  for (const [key, value] of [['user.name', 'Shopfloor'], ['user.email', 'shopfloor@localhost']]) {
    await git(projectPath, 'config', key).catch(() => git(projectPath, 'config', key, value))
  }
  await commitSetup(projectPath, 'Start project', otherFiles)
}

/** Commits only the files that Shopfloor writes when it sets a project up. */
export async function commitSetup(projectPath: string, message: string, otherFiles: string[] = []): Promise<void> {
  const files = ['.gitignore', 'shopfloor.yaml', ...otherFiles]
  await git(projectPath, 'add', '--', ...files)
  if ((await git(projectPath, 'status', '--porcelain', '--', ...files)) === '') return
  await git(projectPath, 'commit', '-q', '-m', message, '--', ...files)
}

export async function hasRemote(projectPath: string): Promise<boolean> {
  return git(projectPath, 'remote').then((remotes) => remotes !== '', () => false)
}
