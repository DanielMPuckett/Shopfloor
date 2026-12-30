import type { GithubIssueFilter, GithubIssueSummary, GithubReviewComment, PostReviewCommentParams } from '@shared/ipc-types'
import { saveCredential, loadCredential, clearCredential } from '../providers/keychain'

// ---------------------------------------------------------------------------
// GitHub OAuth Device Flow
//
// Device Flow needs only a public `client_id` (no client secret) — the
// standard mechanism for CLI/desktop apps per GitHub's own OAuth docs. The
// client_id below must belong to a real GitHub OAuth App registered by the
// project maintainer; it is read from an env var rather than hardcoded so a
// placeholder never silently ships as if it were a working value.
// ---------------------------------------------------------------------------

const GITHUB_TOKEN_KEY = 'shopfloor.github.token'
const DEVICE_CODE_URL = 'https://github.com/login/device/code'
const ACCESS_TOKEN_URL = 'https://github.com/login/oauth/access_token'

function getClientId(): string {
  const clientId = process.env['SHOPFLOOR_GITHUB_CLIENT_ID']
  if (!clientId) {
    throw new Error(
      'GitHub integration is not configured: SHOPFLOOR_GITHUB_CLIENT_ID is not set. ' +
        'Register a GitHub OAuth App (Device Flow enabled) and set its client ID.'
    )
  }
  return clientId
}

/** Whether this build can sign in through the browser. A token always works. */
export function isBrowserSignInAvailable(): boolean {
  return Boolean(process.env['SHOPFLOOR_GITHUB_CLIENT_ID'])
}

export interface DeviceFlowStart {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

export type DeviceFlowPollResult =
  | { status: 'pending' }
  | { status: 'slow_down'; interval: number }
  | { status: 'success' }
  | { status: 'expired' }
  | { status: 'error'; message: string }

interface DeviceCodeResponse {
  device_code: string
  user_code: string
  verification_uri: string
  expires_in: number
  interval: number
}

interface AccessTokenResponse {
  access_token?: string
  error?: string
  interval?: number
}

export async function startDeviceFlow(): Promise<DeviceFlowStart> {
  const response = await fetch(DEVICE_CODE_URL, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: getClientId(), scope: 'repo' })
  })
  if (!response.ok) {
    throw new Error(`GitHub device flow start failed: ${response.status}`)
  }
  const data = (await response.json()) as DeviceCodeResponse
  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: data.verification_uri,
    expiresIn: data.expires_in,
    interval: data.interval
  }
}

export async function pollDeviceFlow(deviceCode: string): Promise<DeviceFlowPollResult> {
  const response = await fetch(ACCESS_TOKEN_URL, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: getClientId(),
      device_code: deviceCode,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
    })
  })
  const data = (await response.json()) as AccessTokenResponse

  if (data.access_token) {
    await saveGithubToken(data.access_token)
    return { status: 'success' }
  }

  switch (data.error) {
    case 'authorization_pending':
      return { status: 'pending' }
    case 'slow_down':
      return { status: 'slow_down', interval: data.interval ?? 5 }
    case 'expired_token':
      return { status: 'expired' }
    default:
      return { status: 'error', message: data.error ?? 'Unknown error from GitHub' }
  }
}

// ---------------------------------------------------------------------------
// Token storage — same keychain mechanism every other credential uses
// ---------------------------------------------------------------------------

export function saveGithubToken(token: string): Promise<void> {
  return saveCredential(GITHUB_TOKEN_KEY, token)
}

export function loadGithubToken(): Promise<string | null> {
  return loadCredential(GITHUB_TOKEN_KEY)
}

export function clearGithubToken(): void {
  clearCredential(GITHUB_TOKEN_KEY)
}

export async function isGithubConnected(): Promise<boolean> {
  return (await loadGithubToken()) !== null
}

// ---------------------------------------------------------------------------
// Pull request creation via the GitHub REST API — replaces a `gh` CLI
// shell-out, which required the CLI to be installed/authenticated
// separately from Shopfloor's own OAuth connection.
// ---------------------------------------------------------------------------

export type GithubOutputErrorReason =
  | 'not_connected'
  | 'invalid_token'
  | 'api_error'
  | 'no_repo_configured'
  | 'not_found'
  | 'merge_conflict'

export class GithubOutputError extends Error {
  readonly reason: GithubOutputErrorReason
  constructor(message: string, reason: GithubOutputErrorReason) {
    super(message)
    this.reason = reason
  }
}

export interface CreatePullRequestParams {
  repo: string
  title: string
  body: string
  head: string
  base: string
}

export interface CreatePullRequestResult {
  url: string
  number: number
}

export async function createPullRequest(params: CreatePullRequestParams): Promise<CreatePullRequestResult> {
  const token = await loadGithubToken()
  if (token == null) {
    throw new GithubOutputError(
      'GitHub is not connected. Connect your GitHub account in Settings to create pull requests.',
      'not_connected'
    )
  }

  const response = await fetch(`https://api.github.com/repos/${params.repo}/pulls`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ title: params.title, body: params.body, head: params.head, base: params.base })
  })

  if (response.status === 401 || response.status === 403) {
    throw new GithubOutputError(
      'Your GitHub connection has expired or is invalid. Reconnect your GitHub account in Settings.',
      'invalid_token'
    )
  }
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new GithubOutputError(`GitHub pull request creation failed: ${response.status} ${text}`, 'api_error')
  }

  const data = (await response.json()) as { html_url: string; number: number }
  return { url: data.html_url, number: data.number }
}

// ---------------------------------------------------------------------------
// Open issue listing — powers the "fetch issue -> create task" UI entry
// point.
// ---------------------------------------------------------------------------

interface IssueResponse {
  number: number
  title: string
  body: string | null
  html_url: string
  labels?: Array<string | { name?: string }>
  pull_request?: unknown
}

/** The newest open issues, only those with the text and the label when there are any. At most 50. */
export async function listOpenIssues(repo: string, { text = '', label = '' }: GithubIssueFilter = {}): Promise<GithubIssueSummary[]> {
  const token = await requireGithubToken('browse issues')
  // A colon would make GitHub read a word as a filter, such as another repository
  const words = text.replaceAll(/[:"]/g, ' ').trim()
  const query = new URLSearchParams({ per_page: '50' })
  if (words === '') {
    query.set('state', 'open')
    if (label !== '') query.set('labels', label)
  } else {
    query.set('q', [`repo:${repo}`, 'is:issue', 'is:open', ...(label !== '' ? [`label:"${label}"`] : []), words].join(' '))
  }
  const response = await fetch(`https://api.github.com/${words === '' ? `repos/${repo}` : 'search'}/issues?${query}`, {
    headers: GITHUB_API_HEADERS(token)
  })
  if (!response.ok) await throwGithubErrorResponse(response, 'issue list')

  const data = (await response.json()) as IssueResponse[] | { items: IssueResponse[] }
  // The issues endpoint also returns PRs — exclude anything with a pull_request field.
  return (Array.isArray(data) ? data : data.items)
    .filter((i) => i.pull_request == null)
    .map((i) => ({
      number: i.number,
      title: i.title,
      body: i.body ?? '',
      url: i.html_url,
      labels: (i.labels ?? []).map((l) => (typeof l === 'string' ? l : (l.name ?? '')))
    }))
}

export async function listIssueLabels(repo: string): Promise<string[]> {
  const token = await requireGithubToken('browse issues')
  const labels = await getAllPages<{ name: string }>(`repos/${repo}/labels`, token, 'label list')
  return labels.map((label) => label.name)
}

// ---------------------------------------------------------------------------
// PR review (M3-04) — list open PRs, read a diff, comment, approve/request
// changes, and merge. Shares `GithubOutputError`'s reason-coded shape with
// the rest of this file; two reasons are added for cases none of the above
// calls could hit: `not_found` (PR number doesn't exist / was deleted) and
// `merge_conflict` (GitHub refuses the merge — not mergeable, stale head
// sha, required checks not met, etc.)
// ---------------------------------------------------------------------------

/** Loads the stored token or throws the same `not_connected` error every other call here throws. */
async function requireGithubToken(actionDescription: string): Promise<string> {
  const token = await loadGithubToken()
  if (token == null) {
    throw new GithubOutputError(
      `GitHub is not connected. Connect your GitHub account in Settings to ${actionDescription}.`,
      'not_connected'
    )
  }
  return token
}

/** GitHub's own words about a failed request, without the JSON around them. */
async function reasonOf(response: Response): Promise<string> {
  const text = await response.text().catch(() => '')
  try {
    const { message, errors } = JSON.parse(text) as { message?: string; errors?: Array<string | { message?: string }> }
    const details = errors?.map((error) => (typeof error === 'string' ? error : error.message)).filter(Boolean) ?? []
    return [message, ...details].join(' ') || text
  } catch {
    return text
  }
}

/** Translates a non-ok GitHub response into the matching `GithubOutputError` reason. */
async function throwGithubErrorResponse(response: Response, actionDescription: string): Promise<never> {
  if (response.status === 401 || response.status === 403) {
    throw new GithubOutputError(
      'Your GitHub connection has expired or is invalid. Reconnect your GitHub account in Settings.',
      'invalid_token'
    )
  }
  if (response.status === 404) {
    throw new GithubOutputError(`GitHub ${actionDescription} failed: not found (404)`, 'not_found')
  }
  if (response.status === 405 || response.status === 409) {
    const text = await reasonOf(response)
    throw new GithubOutputError(`GitHub ${actionDescription} failed: ${response.status} ${text}`, 'merge_conflict')
  }
  const text = await reasonOf(response)
  throw new GithubOutputError(`GitHub ${actionDescription} failed: ${response.status} ${text}`, 'api_error')
}

const GITHUB_API_HEADERS = (token: string): Record<string, string> => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'Content-Type': 'application/json'
})

export interface GithubPullRequestSummary {
  number: number
  title: string
  body: string
  url: string
  author: string
  draft: boolean
  headRef: string
  headSha: string
  baseRef: string
}

export async function listOpenPullRequests(repo: string): Promise<GithubPullRequestSummary[]> {
  const token = await requireGithubToken('browse pull requests')

  const response = await fetch(`https://api.github.com/repos/${repo}/pulls?state=open&per_page=50`, {
    headers: GITHUB_API_HEADERS(token)
  })
  if (!response.ok) await throwGithubErrorResponse(response, 'pull request list')

  const data = (await response.json()) as Array<{
    number: number
    title: string
    body: string | null
    html_url: string
    draft: boolean
    user: { login: string } | null
    head: { ref: string; sha: string }
    base: { ref: string }
  }>
  return data.map((pr) => ({
    number: pr.number,
    title: pr.title,
    body: pr.body ?? '',
    url: pr.html_url,
    author: pr.user?.login ?? '',
    draft: pr.draft,
    headRef: pr.head.ref,
    headSha: pr.head.sha,
    baseRef: pr.base.ref
  }))
}

// Not exported: only for the commit that a pull request is at now.
async function getPullRequest(
  repo: string,
  prNumber: number,
  token: string
): Promise<{ head: { sha: string } }> {
  const response = await fetch(`https://api.github.com/repos/${repo}/pulls/${prNumber}`, {
    headers: GITHUB_API_HEADERS(token)
  })
  if (!response.ok) await throwGithubErrorResponse(response, `pull request #${prNumber} lookup`)
  return (await response.json()) as { head: { sha: string } }
}

export interface GithubState {
  number: number
  title: string
  url: string
  state: 'open' | 'draft' | 'merged' | 'closed'
  merged?: { at: number; sha: string }
}

/** The newest pull request of a branch, or null when it has none. */
export async function getPullRequestOfBranch(repo: string, branch: string): Promise<GithubState | null> {
  const token = await requireGithubToken('see your pull requests')
  const head = encodeURIComponent(`${repo.split('/')[0]}:${branch}`)
  const response = await fetch(`https://api.github.com/repos/${repo}/pulls?state=all&per_page=1&head=${head}`, { headers: GITHUB_API_HEADERS(token) })
  if (!response.ok) await throwGithubErrorResponse(response, 'pull request lookup')
  const [pr] = (await response.json()) as Array<{ number: number; title: string; html_url: string; state: string; draft: boolean; merged_at: string | null; merge_commit_sha: string | null }>
  if (pr == null) return null
  const { number, title, html_url: url, merged_at: at, merge_commit_sha: sha } = pr
  if (at != null) return { number, title, url, state: 'merged', ...(sha != null ? { merged: { at: Date.parse(at), sha } } : {}) }
  return { number, title, url, state: pr.state === 'closed' ? 'closed' : pr.draft ? 'draft' : 'open' }
}

export async function getIssueState(repo: string, number: number): Promise<GithubState> {
  const token = await requireGithubToken('see your issues')
  const response = await fetch(`https://api.github.com/repos/${repo}/issues/${number}`, { headers: GITHUB_API_HEADERS(token) })
  if (!response.ok) await throwGithubErrorResponse(response, `issue #${number} lookup`)
  const issue = (await response.json()) as { title: string; html_url: string; state: string }
  return { number, title: issue.title, url: issue.html_url, state: issue.state === 'closed' ? 'closed' : 'open' }
}

/** Every page of a list. GitHub gives at most 100 entries at a time. */
async function getAllPages<T>(path: string, token: string, what: string): Promise<T[]> {
  const all: T[] = []
  for (let page = 1; ; page++) {
    const response = await fetch(`https://api.github.com/${path}?per_page=100&page=${page}`, { headers: GITHUB_API_HEADERS(token) })
    if (!response.ok) await throwGithubErrorResponse(response, what)
    const entries = (await response.json()) as T[]
    all.push(...entries)
    if (entries.length < 100) return all
  }
}

// `status` here is GitHub's per-file status for this diff: 'added' | 'removed'
// | 'modified' | 'renamed' | 'copied' | 'changed' | 'unchanged'.
export interface GithubPullRequestFile {
  filename: string
  status: string
  additions: number
  deletions: number
  changes: number
  /** Unified diff patch for this file; null for binary files or diffs GitHub didn't generate one for. */
  patch: string | null
}

// Uses the per-file "files changed" endpoint rather than the raw unified-diff
// endpoint: it gives the review UI a file list with additions/deletions and
// a per-file patch directly, which is what a PR review screen (file tree +
// diff viewer, line-by-line commenting) needs — a single raw diff blob would
// just have to be re-split into the same shape downstream.
export async function getPullRequestDiff(repo: string, prNumber: number): Promise<GithubPullRequestFile[]> {
  const token = await requireGithubToken('read pull request diffs')

  const data = await getAllPages<{
    filename: string
    status: string
    additions: number
    deletions: number
    changes: number
    patch?: string
  }>(`repos/${repo}/pulls/${prNumber}/files`, token, `pull request #${prNumber} diff`)
  return data.map((f) => ({
    filename: f.filename,
    status: f.status,
    additions: f.additions,
    deletions: f.deletions,
    changes: f.changes,
    patch: f.patch ?? null
  }))
}

interface ReviewCommentResponse {
  id: number
  in_reply_to_id?: number
  path: string
  /** Null when the line is no longer in the pull request's diff. */
  line?: number | null
  side?: 'LEFT' | 'RIGHT'
  start_line?: number | null
  body: string
  user: { login: string } | null
  created_at: string
  html_url: string
}

function toReviewComment(comment: ReviewCommentResponse): GithubReviewComment {
  return {
    id: comment.id,
    replyTo: comment.in_reply_to_id ?? null,
    path: comment.path,
    line: comment.line ?? null,
    side: comment.side ?? 'RIGHT',
    startLine: comment.start_line ?? null,
    body: comment.body,
    author: comment.user?.login ?? '',
    createdAt: Date.parse(comment.created_at),
    url: comment.html_url
  }
}

/** The comments on lines of a pull request, with their replies, oldest first. */
export async function listPullRequestReviewComments(repo: string, prNumber: number): Promise<GithubReviewComment[]> {
  const token = await requireGithubToken('read pull request comments')
  const comments = await getAllPages<ReviewCommentResponse>(`repos/${repo}/pulls/${prNumber}/comments`, token, `pull request #${prNumber} comments`)
  return comments.map(toReviewComment)
}

export async function postPullRequestReviewComment(
  repo: string,
  prNumber: number,
  { place, body }: PostReviewCommentParams
): Promise<GithubReviewComment> {
  const token = await requireGithubToken('comment on a pull request')
  const comments = `https://api.github.com/repos/${repo}/pulls/${prNumber}/comments`
  const response = await fetch('replyTo' in place ? `${comments}/${place.replyTo}/replies` : comments, {
    method: 'POST',
    headers: GITHUB_API_HEADERS(token),
    body: JSON.stringify(
      'replyTo' in place
        ? { body }
        : {
            body,
            // The version that the person was reading, so the line is the right one after a push, too
            commit_id: place.commitSha,
            path: place.path,
            line: place.line,
            side: place.side,
            ...(place.start != null && { start_line: place.start.line, start_side: place.start.side })
          }
    )
  })
  if (!response.ok) await throwGithubErrorResponse(response, `pull request #${prNumber} comment`)
  return toReviewComment((await response.json()) as ReviewCommentResponse)
}

export interface SubmitPullRequestReviewParams {
  event: 'APPROVE' | 'REQUEST_CHANGES'
  body?: string
}

export interface GithubReviewResult {
  id: number
  state: string
  url: string
}

export async function submitPullRequestReview(
  repo: string,
  prNumber: number,
  params: SubmitPullRequestReviewParams
): Promise<GithubReviewResult> {
  const token = await requireGithubToken('review a pull request')

  const response = await fetch(`https://api.github.com/repos/${repo}/pulls/${prNumber}/reviews`, {
    method: 'POST',
    headers: GITHUB_API_HEADERS(token),
    body: JSON.stringify({ event: params.event, body: params.body ?? '' })
  })
  if (!response.ok) await throwGithubErrorResponse(response, `pull request #${prNumber} review`)

  const data = (await response.json()) as { id: number; state: string; html_url: string }
  return { id: data.id, state: data.state, url: data.html_url }
}

export interface MergePullRequestParams {
  method?: 'merge' | 'squash' | 'rebase'
}

export interface GithubMergeResult {
  merged: boolean
  sha: string
  message: string
}

export async function mergePullRequest(
  repo: string,
  prNumber: number,
  params: MergePullRequestParams = {}
): Promise<GithubMergeResult> {
  const token = await requireGithubToken('merge a pull request')

  const response = await fetch(`https://api.github.com/repos/${repo}/pulls/${prNumber}/merge`, {
    method: 'PUT',
    headers: GITHUB_API_HEADERS(token),
    body: JSON.stringify({ merge_method: params.method ?? 'merge' })
  })
  if (!response.ok) await throwGithubErrorResponse(response, `pull request #${prNumber} merge`)

  const data = (await response.json()) as { merged: boolean; sha: string; message: string }
  return { merged: data.merged, sha: data.sha, message: data.message }
}

// ---------------------------------------------------------------------------
// Account and repositories: what setting up a project needs
// ---------------------------------------------------------------------------

async function fetchLogin(token: string): Promise<string> {
  const response = await fetch('https://api.github.com/user', {
    headers: GITHUB_API_HEADERS(token),
    signal: AbortSignal.timeout(10_000)
  })
  if (!response.ok) {
    throw new GithubOutputError(
      response.status === 401 ? "GitHub doesn't accept this token." : `GitHub sign-in failed: ${response.status}`,
      response.status === 401 ? 'invalid_token' : 'api_error'
    )
  }
  return ((await response.json()) as { login: string }).login
}

/** Saves a personal access token once GitHub has accepted it. */
export async function connectWithToken(token: string): Promise<void> {
  const trimmed = token.trim()
  // A header can't hold anything else, and fetch would put the token in its error.
  if (!/^[\w-]+$/.test(trimmed)) throw new GithubOutputError("GitHub doesn't accept this token.", 'invalid_token')
  await fetchLogin(trimmed)
  await saveGithubToken(trimmed)
}

export async function getAccountLogin(): Promise<string> {
  return fetchLogin(await requireGithubToken('use your account'))
}

export interface GithubRepository {
  fullName: string
  cloneUrl: string
  defaultBranch: string
}

async function readRepository(response: Response): Promise<GithubRepository> {
  const data = (await response.json()) as { full_name: string; clone_url: string; default_branch: string }
  return { fullName: data.full_name, cloneUrl: data.clone_url, defaultBranch: data.default_branch }
}

export async function getRepository(repo: string): Promise<GithubRepository> {
  const token = await requireGithubToken('use a repository')
  const response = await fetch(`https://api.github.com/repos/${repo}`, { headers: GITHUB_API_HEADERS(token) })
  if (response.status === 404) {
    throw new GithubOutputError(`GitHub has no ${repo} that your account can open.`, 'not_found')
  }
  if (!response.ok) await throwGithubErrorResponse(response, `lookup of ${repo}`)
  return readRepository(response)
}

export async function hasBranches(repo: string): Promise<boolean> {
  const token = await requireGithubToken('use a repository')
  const response = await fetch(`https://api.github.com/repos/${repo}/branches?per_page=1`, {
    headers: GITHUB_API_HEADERS(token)
  })
  if (!response.ok) await throwGithubErrorResponse(response, `branches of ${repo}`)
  return ((await response.json()) as unknown[]).length > 0
}

export async function createRepository(name: string, isPrivate: boolean): Promise<GithubRepository> {
  const token = await requireGithubToken('create a repository')
  const response = await fetch('https://api.github.com/user/repos', {
    method: 'POST',
    headers: GITHUB_API_HEADERS(token),
    body: JSON.stringify({ name, private: isPrivate })
  })
  if (response.status === 403 || response.status === 404) {
    throw new GithubOutputError("Your GitHub token isn't allowed to create repositories.", 'api_error')
  }
  if (response.status === 422) {
    throw new GithubOutputError(`GitHub can't create "${name}". You may already have a repository with that name.`, 'api_error')
  }
  if (!response.ok) await throwGithubErrorResponse(response, 'repository creation')
  return readRepository(response)
}

/**
 * The environment for a git command that talks to GitHub, signed in as the
 * connected account. The token goes in the environment, where the process list
 * doesn't show it, and git sends it to github.com only.
 */
export async function githubGitEnv(): Promise<NodeJS.ProcessEnv> {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  const token = await loadGithubToken()
  if (token == null) return env
  const count = Number(process.env['GIT_CONFIG_COUNT'] ?? 0)
  return {
    ...env,
    GIT_CONFIG_COUNT: String(count + 1),
    [`GIT_CONFIG_KEY_${count}`]: 'http.https://github.com/.extraheader',
    [`GIT_CONFIG_VALUE_${count}`]: `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`
  }
}

// ---------------------------------------------------------------------------
// CI check-runs + deploy status (M3-05) — same `GithubOutputError` shape as
// everything above. Built for the Hub's "needs you" list (M3-07): a failing
// check or failed deploy on an open PR should surface there. `ref` on the two
// single-purpose calls below is any commit-ish (a PR's head SHA, same as
// `postPullRequestReviewComment` already resolves it) rather than a PR
// number, because both GitHub endpoints are keyed on a commit, not a PR —
// keeping that in the function signature (instead of secretly taking a PR
// number and resolving it internally) lets a caller that already *has* a SHA
// query directly, without an extra PR lookup.
// ---------------------------------------------------------------------------

export interface GithubCheckRun {
  name: string
  /** GitHub's run lifecycle state: 'queued' | 'in_progress' | 'completed'. */
  status: string
  /** Only meaningful once `status` is 'completed': 'success' | 'failure' | 'neutral' |
   *  'cancelled' | 'skipped' | 'timed_out' | 'action_required' | null. */
  conclusion: string | null
}

export async function getCommitCheckRuns(repo: string, ref: string): Promise<GithubCheckRun[]> {
  const token = await requireGithubToken('read check runs for a commit')

  const response = await fetch(`https://api.github.com/repos/${repo}/commits/${ref}/check-runs?per_page=100`, {
    headers: GITHUB_API_HEADERS(token)
  })
  if (!response.ok) await throwGithubErrorResponse(response, `check runs for ${ref}`)

  const data = (await response.json()) as {
    check_runs: Array<{ name: string; status: string; conclusion: string | null }>
  }
  return data.check_runs.map((c) => ({ name: c.name, status: c.status, conclusion: c.conclusion }))
}

export interface GithubDeploymentStatus {
  environment: string
  /** GitHub's deployment-status state: 'error' | 'failure' | 'inactive' | 'in_progress' |
   *  'queued' | 'pending' | 'success'. Defaults to 'pending' when a deployment has no
   *  status posted yet. */
  state: string
}

export async function getDeploymentStatuses(repo: string, ref: string): Promise<GithubDeploymentStatus[]> {
  const token = await requireGithubToken('read deployment statuses for a commit')

  const deploymentsResponse = await fetch(
    `https://api.github.com/repos/${repo}/deployments?ref=${encodeURIComponent(ref)}&per_page=50`,
    { headers: GITHUB_API_HEADERS(token) }
  )
  if (!deploymentsResponse.ok) await throwGithubErrorResponse(deploymentsResponse, `deployments for ${ref}`)

  const deployments = (await deploymentsResponse.json()) as Array<{ id: number; environment: string }>

  // Deployment state lives on a separate "deployment status" sub-resource,
  // not the deployment object itself — GitHub models a deployment as a
  // target (environment) with a timeline of statuses posted against it.
  // The statuses list is newest-first, so the first entry is the current state.
  return Promise.all(
    deployments.map(async (deployment) => {
      const statusResponse = await fetch(
        `https://api.github.com/repos/${repo}/deployments/${deployment.id}/statuses?per_page=1`,
        { headers: GITHUB_API_HEADERS(token) }
      )
      if (!statusResponse.ok) {
        await throwGithubErrorResponse(statusResponse, `deployment #${deployment.id} status`)
      }
      const statusData = (await statusResponse.json()) as Array<{ state: string }>
      return { environment: deployment.environment, state: statusData[0]?.state ?? 'pending' }
    })
  )
}

export interface GithubPullRequestChecksSummary {
  headSha: string
  checkRuns: GithubCheckRun[]
  deploymentStatuses: GithubDeploymentStatus[]
  /** Derived: true if any check concluded in failure or any deployment is in a failed
   *  state. This is the one field the Hub actually needs to decide whether a PR belongs
   *  in the "needs you" list — the rest is kept in case a future Hub detail view wants
   *  to show individual check/deploy names, so callers don't have to re-fetch. */
  hasFailure: boolean
}

const FAILING_CHECK_CONCLUSIONS = new Set(['failure', 'timed_out', 'action_required'])
const FAILING_DEPLOYMENT_STATES = new Set(['error', 'failure'])

// Combined helper for the Hub's future cheap-query needs (M3-07): resolves a
// PR's head SHA once, then fetches check-runs and deployment statuses for it
// in parallel, plus a pre-computed `hasFailure`. Querying every open PR for
// "needs you" status should cost one PR lookup + two commit-scoped calls per
// PR, not force each caller to re-derive the head SHA or re-implement the
// failure rule.
export async function getPullRequestChecksSummary(
  repo: string,
  prNumber: number
): Promise<GithubPullRequestChecksSummary> {
  const token = await requireGithubToken('read CI and deploy status for a pull request')
  const pr = await getPullRequest(repo, prNumber, token)
  const headSha = pr.head.sha

  const [checkRuns, deploymentStatuses] = await Promise.all([
    getCommitCheckRuns(repo, headSha),
    getDeploymentStatuses(repo, headSha)
  ])

  const hasFailure =
    checkRuns.some((c) => c.conclusion != null && FAILING_CHECK_CONCLUSIONS.has(c.conclusion)) ||
    deploymentStatuses.some((d) => FAILING_DEPLOYMENT_STATES.has(d.state))

  return { headSha, checkRuns, deploymentStatuses, hasFailure }
}
