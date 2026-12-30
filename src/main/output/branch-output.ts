import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { join, resolve } from 'path'
import { promisify } from 'util'
import type Database from 'better-sqlite3'
import type { ShopfloorConfig } from '../../shared/pipeline-types'
import { createPullRequest, GithubOutputError, githubGitEnv } from '../integrations/github'
import { getRuleOverridesForRun } from '../pipeline/rule-override-service'

const execFileAsync = promisify(execFile)

async function getDefaultBranch(projectPath: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', [
      '-C', projectPath, 'symbolic-ref', 'refs/remotes/origin/HEAD'
    ])
    return stdout.trim().replace('refs/remotes/origin/', '')
  } catch {
    const { stdout } = await execFileAsync('git', ['-C', projectPath, 'rev-parse', '--abbrev-ref', 'HEAD'])
    return stdout.trim()
  }
}

/**
 * With a GitHub repository set up, pushes as the account connected in Shopfloor,
 * so that it works without a git sign-in on this computer. If that account may
 * not push, git's own sign-in still can.
 */
async function pushBranch(projectPath: string, branchName: string, asGithubAccount: boolean): Promise<void> {
  const args = ['-C', projectPath, 'push', 'origin', branchName]
  if (asGithubAccount) {
    try {
      await execFileAsync('git', args, { env: await githubGitEnv() })
      return
    } catch {
      // Falls through to git's own sign-in.
    }
  }
  await execFileAsync('git', args)
}

// ---------------------------------------------------------------------------
// Public interfaces
// ---------------------------------------------------------------------------

export interface BranchOutputOptions {
  db: Database.Database
  projectPath: string
  runId: string
  worktreePath: string
  branchName: string
  config: ShopfloorConfig
  taskTitle: string
  /** Commit without the project's hooks, which could be code from the run that nobody has read. */
  withoutHooks?: boolean
  sourceIssueNumber?: number | null
}

export interface BranchOutputResult {
  mode: 'pr' | 'branch' | 'local'
  branchName: string
  branchUrl: string | null
  prUrl: string | null
  /** The branch holds work that was not pushed, so it must not be deleted. */
  unpushedWork: boolean
}

// ---------------------------------------------------------------------------
// URL construction helpers
// ---------------------------------------------------------------------------

/**
 * Parse a git remote URL and return a branch URL.
 *
 * Supports:
 *   git@github.com:owner/repo.git
 *   https://github.com/owner/repo
 *   git@gitlab.com:owner/repo.git
 *   https://gitlab.com/owner/repo
 */
export function constructBranchUrl(remoteUrl: string, branchName: string): string | null {
  const trimmed = remoteUrl.trim()

  // SSH format: git@<host>:<owner>/<repo>[.git]
  const sshMatch = /^git@([^:]+):([^/]+\/[^/]+?)(?:\.git)?$/.exec(trimmed)
  if (sshMatch) {
    const host = sshMatch[1]
    const ownerRepo = sshMatch[2]
    const treeSegment = host.includes('gitlab') ? '/-/tree/' : '/tree/'
    return `https://${host}/${ownerRepo}${treeSegment}${branchName}`
  }

  // HTTPS format: https://<host>/<owner>/<repo>[.git]
  const httpsMatch = /^https?:\/\/([^/]+)\/([^/]+\/[^/]+?)(?:\.git)?$/.exec(trimmed)
  if (httpsMatch) {
    const host = httpsMatch[1]
    const ownerRepo = httpsMatch[2]
    const treeSegment = host.includes('gitlab') ? '/-/tree/' : '/tree/'
    return `https://${host}/${ownerRepo}${treeSegment}${branchName}`
  }

  return null
}

// ---------------------------------------------------------------------------
// Core function
// ---------------------------------------------------------------------------

export async function writeBranchOutput(opts: BranchOutputOptions): Promise<BranchOutputResult> {
  const { db, projectPath, runId, worktreePath, branchName, config, taskTitle, withoutHooks, sourceIssueNumber } = opts
  const mode = config.project.output.mode

  await commitAll(worktreePath, `shopfloor: ${taskTitle} [run-${runId}]`, withoutHooks)
  await moveBranchToHead(worktreePath, branchName)

  if (mode === 'local') return keepLocalBranch(opts)

  // Push the branch (shared by both 'branch' and 'pr' modes)
  let branchUrl: string | null = null
  let prUrl: string | null = null

  try {
    await pushBranch(projectPath, branchName, config.integrations?.github?.repo != null)
  } catch {
    // Non-fatal — the work stays on the local branch
    return keepLocalBranch(opts)
  }

  // Construct the branch URL from the remote
  try {
    const { stdout } = await execFileAsync('git', [
      '-C',
      projectPath,
      'remote',
      'get-url',
      'origin'
    ])
    branchUrl = constructBranchUrl(stdout, branchName)
  } catch {
    // Non-fatal — URL construction is best-effort
  }

  // Saved before the pull request is attempted, so the task page can name the
  // branch even when that fails.
  db.prepare(`UPDATE runs SET branch_name = ?, branch_url = ? WHERE id = ?`).run(branchName, branchUrl, runId)

  if (mode === 'pr') {
    const repo = config.integrations?.github?.repo
    if (repo == null) {
      throw new GithubOutputError(
        'No GitHub repo is configured in shopfloor.yaml (integrations.github.repo). Set it in Settings.',
        'no_repo_configured'
      )
    }

    const baseBody =
      sourceIssueNumber != null
        ? `Created by Shopfloor run ${runId}\n\nCloses #${sourceIssueNumber}`
        : `Created by Shopfloor run ${runId}`

    // Post-milestone-5 rule-override display ticket: append an overrides
    // section only when there's at least one recorded override for this run
    // — a run with none must produce a byte-identical body to before this
    // ticket, no empty/placeholder "## Rule overrides" heading.
    const overrides = getRuleOverridesForRun(db, runId)
    const body =
      overrides.length > 0
        ? `${baseBody}\n\n## Rule overrides\n${overrides
            .map((o) => `- \`${o.ruleId}\` at \`${o.nodeId}\` — overridden by ${o.overriddenBy}: ${o.reason}`)
            .join('\n')}`
        : baseBody
    try {
      const base = await getDefaultBranch(projectPath)
      const pr = await createPullRequest({ repo, title: taskTitle, body, head: branchName, base })
      prUrl = pr.url
    } catch (err) {
      if (err instanceof GithubOutputError) throw err
      // E.g. no network. The branch is already pushed, so the caller must not
      // take this for work that could not be saved.
      throw new GithubOutputError(err instanceof Error ? err.message : String(err), 'api_error')
    }
    db.prepare(`UPDATE runs SET branch_url = ? WHERE id = ?`).run(prUrl, runId)
  }

  return { mode, branchName, branchUrl, prUrl, unpushedWork: false }
}

// Where custom steps put their declared outputs for Shopfloor to read (see
// runner.ts). It is not part of the run's work.
const STEP_OUTPUTS_DIR = '.shopfloor-step-outputs'

/**
 * For git in a run's copy. A project can keep its hooks in the project itself,
 * where the run can change them. A copy's `.git` is a file, so nothing is there.
 */
const noHooks = (worktreePath: string): string[] => ['-C', worktreePath, '-c', `core.hooksPath=${join(worktreePath, '.git', 'none')}`]

const COMMIT_HOOKS = ['pre-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit']

/** Whether the project does something of its own at each commit. */
export async function hasCommitHooks(worktreePath: string): Promise<boolean> {
  const { stdout } = await execFileAsync('git', ['-C', worktreePath, 'rev-parse', '--git-path', 'hooks'])
  return COMMIT_HOOKS.some((name) => existsSync(join(resolve(worktreePath, stdout.trim()), name)))
}

async function stageAll(worktreePath: string): Promise<void> {
  await execFileAsync('git', [...noHooks(worktreePath), 'add', '-A', '--', '.', `:(exclude)${STEP_OUTPUTS_DIR}`])
}

/** Whether what is staged differs from `commit`. */
async function stagedDiffersFrom(worktreePath: string, commit: string): Promise<boolean> {
  try {
    await execFileAsync('git', ['-C', worktreePath, 'diff', '--staged', '--quiet', commit])
    return false
  } catch (err) {
    // Exit code 1 means "different"; anything else means git itself failed.
    if ((err as { code?: unknown }).code === 1) return true
    throw err
  }
}

async function commitAll(worktreePath: string, message: string, withoutHooks = false): Promise<void> {
  await stageAll(worktreePath)
  if (await stagedDiffersFrom(worktreePath, 'HEAD')) {
    await execFileAsync('git', [...(withoutHooks ? noHooks(worktreePath) : ['-C', worktreePath]), 'commit', '-m', message])
  }
}

/** Whether a run left any file different from how it found it, committed or not. */
export async function hasChanges(worktreePath: string, baseCommit: string): Promise<boolean> {
  await stageAll(worktreePath)
  return stagedDiffersFrom(worktreePath, baseCommit)
}

export interface UnfinishedWork {
  db: Database.Database
  runId: string
  worktreePath: string
  branchName: string
  baseCommit: string
  taskTitle: string
}

/**
 * Keeps the work of a run that failed, was rejected or was stopped, on its own
 * local branch. It is never pushed. Returns whether there was anything to keep.
 */
export async function saveUnfinishedWork(work: UnfinishedWork): Promise<boolean> {
  const { db, runId, worktreePath, branchName, baseCommit, taskTitle } = work
  if (!(await hasChanges(worktreePath, baseCommit))) return false
  // Unfinished work can't be expected to pass the project's commit hooks.
  await commitAll(worktreePath, `shopfloor (unfinished): ${taskTitle} [run-${runId}]`, true)
  await moveBranchToHead(worktreePath, branchName)
  db.prepare(`UPDATE runs SET branch_name = ? WHERE id = ?`).run(branchName, runId)
  return true
}

/**
 * A step can leave the worktree on a detached HEAD or on another branch. The
 * run's work is then there, and not on the run's branch, which is the only one
 * that is pushed or kept. Throws if moving the branch would drop commits.
 */
async function moveBranchToHead(worktreePath: string, branchName: string): Promise<void> {
  const { stdout } = await execFileAsync('git', ['-C', worktreePath, 'rev-parse', 'HEAD', branchName])
  const [head, tip] = stdout.trim().split('\n')
  if (head === tip) return

  try {
    await execFileAsync('git', ['-C', worktreePath, 'merge-base', '--is-ancestor', branchName, 'HEAD'])
  } catch {
    throw new Error(`A step switched away from ${branchName}, which has other commits.`)
  }
  await execFileAsync('git', [...noHooks(worktreePath), 'branch', '--force', branchName, 'HEAD'])
}

/** The result for a branch that was not pushed. A run that changed nothing has nothing to keep. */
async function keepLocalBranch(opts: BranchOutputOptions): Promise<BranchOutputResult> {
  const { db, projectPath, runId, branchName, config } = opts
  const unpushedWork = await hasOwnCommits(projectPath, branchName)
  if (unpushedWork) {
    db.prepare(`UPDATE runs SET branch_name = ? WHERE id = ?`).run(branchName, runId)
  }
  return { mode: config.project.output.mode, branchName, branchUrl: null, prUrl: null, unpushedWork }
}

/** Whether `branchName` has commits that the project's current checkout lacks. */
async function hasOwnCommits(projectPath: string, branchName: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync('git', [
      '-C', projectPath, 'rev-list', '--max-count=1', branchName, '--not', 'HEAD'
    ])
    return stdout.trim() !== ''
  } catch {
    // Can't tell: an extra branch is harmless, a deleted one is lost work.
    return true
  }
}
