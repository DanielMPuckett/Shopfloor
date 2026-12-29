import { execFile } from 'child_process'
import { promisify } from 'util'
import type Database from 'better-sqlite3'
import { runCommit } from './unfinished-work'

const execFileAsync = promisify(execFile)

// Written by tools, long, and nothing anyone reads
const GENERATED = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lock', 'Cargo.lock', 'poetry.lock', 'uv.lock']

/** What a run changed, as a diff, also once the project has that work. */
export async function runDiff(db: Database.Database, projectPath: string, runId: string): Promise<string> {
  const git = async (...args: string[]): Promise<string> =>
    (await execFileAsync('git', ['-C', projectPath, ...args], { maxBuffer: 64 * 1024 * 1024 })).stdout.trim()

  const commit = await runCommit(db, projectPath, runId)
  let base = await git('merge-base', 'HEAD', commit)
  if (base === commit) {
    // The project has it: compare with where the branch was before it was merged. A fast-forward leaves no merge.
    const merges = await git('rev-list', '--ancestry-path', '--merges', `${commit}..HEAD`)
    const merge = merges.split('\n').at(-1) ?? ''
    base = merge === '' ? commit : await git('merge-base', `${merge}^1`, commit)
    if (base === commit) base = `${commit}^`
  }
  return git('diff', '--no-color', '--no-ext-diff', base, commit, '--', '.', ...GENERATED.map((name) => `:(exclude,glob)**/${name}`))
}
