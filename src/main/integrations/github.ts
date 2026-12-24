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
    saveGithubToken(data.access_token)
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

export function saveGithubToken(token: string): void {
  saveCredential(GITHUB_TOKEN_KEY, token)
}

export function loadGithubToken(): string | null {
  return loadCredential(GITHUB_TOKEN_KEY)
}

export function clearGithubToken(): void {
  clearCredential(GITHUB_TOKEN_KEY)
}

export function isGithubConnected(): boolean {
  return loadGithubToken() !== null
}

// ---------------------------------------------------------------------------
// Pull request creation via the GitHub REST API — replaces a `gh` CLI
// shell-out, which required the CLI to be installed/authenticated
// separately from Shopfloor's own OAuth connection.
// ---------------------------------------------------------------------------

export type GithubOutputErrorReason = 'not_connected' | 'invalid_token' | 'api_error' | 'no_repo_configured'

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
  const token = loadGithubToken()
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

export interface GithubIssueSummary {
  number: number
  title: string
  body: string
  url: string
}

export async function listOpenIssues(repo: string): Promise<GithubIssueSummary[]> {
  const token = loadGithubToken()
  if (token == null) {
    throw new GithubOutputError(
      'GitHub is not connected. Connect your GitHub account in Settings to browse issues.',
      'not_connected'
    )
  }

  const response = await fetch(`https://api.github.com/repos/${repo}/issues?state=open&per_page=50`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' }
  })

  if (response.status === 401 || response.status === 403) {
    throw new GithubOutputError(
      'Your GitHub connection has expired or is invalid. Reconnect your GitHub account in Settings.',
      'invalid_token'
    )
  }
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new GithubOutputError(`GitHub issue list failed: ${response.status} ${text}`, 'api_error')
  }

  const data = (await response.json()) as Array<{
    number: number
    title: string
    body: string | null
    html_url: string
    pull_request?: unknown
  }>
  // The issues endpoint also returns PRs — exclude anything with a pull_request field.
  return data
    .filter((i) => i.pull_request == null)
    .map((i) => ({ number: i.number, title: i.title, body: i.body ?? '', url: i.html_url }))
}
