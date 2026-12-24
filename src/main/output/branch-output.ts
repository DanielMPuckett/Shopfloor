import { execFile } from 'child_process'
import { promisify } from 'util'
import type Database from 'better-sqlite3'
import type { ShopfloorConfig } from '../../shared/pipeline-types'
import { createPullRequest, GithubOutputError } from '../integrations/github'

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
  sourceIssueNumber?: number | null
}

export interface BranchOutputResult {
  mode: 'pr' | 'branch' | 'local'
  branchName: string
  branchUrl: string | null
  prUrl: string | null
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
  const { db, projectPath, runId, worktreePath, branchName, config, taskTitle, sourceIssueNumber } = opts
  const mode = config.project.output.mode

  if (mode === 'local') {
    return { mode: 'local', branchName, branchUrl: null, prUrl: null }
  }

  // Stage all changes in the worktree, then commit if there is anything to commit.
  await execFileAsync('git', ['-C', worktreePath, 'add', '-A'])

  // Check whether the staging area is non-empty (exit code 1 = has staged changes).
  let hasStagedChanges = false
  try {
    await execFileAsync('git', ['-C', worktreePath, 'diff', '--staged', '--quiet'])
    // exit code 0 → nothing staged
  } catch {
    hasStagedChanges = true
  }

  if (hasStagedChanges) {
    const commitMessage = `shopfloor: ${taskTitle} [run-${runId}]`
    await execFileAsync('git', ['-C', worktreePath, 'commit', '-m', commitMessage])
  } else {
    // eslint-disable-next-line no-console
    console.warn(`[shopfloor] writeBranchOutput: nothing to commit for run ${runId} — pushing existing branch HEAD`)
  }

  // Push the branch (shared by both 'branch' and 'pr' modes)
  let branchUrl: string | null = null
  let prUrl: string | null = null

  try {
    await execFileAsync('git', ['-C', projectPath, 'push', 'origin', branchName])
  } catch {
    // Non-fatal — push failed, return null URLs
    return { mode, branchName, branchUrl: null, prUrl: null }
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

  if (mode === 'pr') {
    const repo = config.integrations?.github?.repo
    if (repo == null) {
      throw new GithubOutputError(
        'No GitHub repo is configured in shopfloor.yaml (integrations.github.repo). Set it in Settings.',
        'no_repo_configured'
      )
    }

    const body =
      sourceIssueNumber != null
        ? `Created by Shopfloor run ${runId}\n\nCloses #${sourceIssueNumber}`
        : `Created by Shopfloor run ${runId}`
    const base = await getDefaultBranch(projectPath)

    const pr = await createPullRequest({ repo, title: taskTitle, body, head: branchName, base })
    prUrl = pr.url
  }

  // Persist to runs table
  const urlToStore = prUrl ?? branchUrl
  db.prepare(`UPDATE runs SET branch_name = ?, branch_url = ? WHERE id = ?`).run(
    branchName,
    urlToStore,
    runId
  )

  return { mode, branchName, branchUrl, prUrl }
}
