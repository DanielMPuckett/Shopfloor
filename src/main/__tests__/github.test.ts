import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock the keychain layer so these tests don't depend on Electron's
// safeStorage or real disk I/O — same seam other provider-credential tests
// would use if they needed one.
const store = new Map<string, string>()
vi.mock('../providers/keychain', () => ({
  saveCredential: vi.fn((key: string, value: string) => { store.set(key, value) }),
  loadCredential: vi.fn((key: string) => store.get(key) ?? null),
  clearCredential: vi.fn((key: string) => { store.delete(key) })
}))

import {
  startDeviceFlow,
  pollDeviceFlow,
  isGithubConnected,
  clearGithubToken,
  saveGithubToken,
  createPullRequest,
  listOpenIssues,
  listOpenPullRequests,
  getPullRequestDiff,
  listPullRequestReviewComments,
  postPullRequestReviewComment,
  submitPullRequestReview,
  mergePullRequest,
  getCommitCheckRuns,
  getDeploymentStatuses,
  getPullRequestChecksSummary,
  GithubOutputError
} from '../integrations/github'

describe('github integration', () => {
  beforeEach(() => {
    store.clear()
    vi.restoreAllMocks()
    process.env['SHOPFLOOR_GITHUB_CLIENT_ID'] = 'test-client-id'
  })

  // ---- startDeviceFlow ------------------------------------------------------

  it('startDeviceFlow() returns the device/user codes from a successful response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          device_code: 'dc-1',
          user_code: 'ABCD-1234',
          verification_uri: 'https://github.com/login/device',
          expires_in: 900,
          interval: 5
        })
      })
    )

    const result = await startDeviceFlow()
    expect(result).toEqual({
      deviceCode: 'dc-1',
      userCode: 'ABCD-1234',
      verificationUri: 'https://github.com/login/device',
      expiresIn: 900,
      interval: 5
    })
  })

  it('startDeviceFlow() throws when the response is not ok', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 400 }))
    await expect(startDeviceFlow()).rejects.toThrow('GitHub device flow start failed: 400')
  })

  it('startDeviceFlow() throws a clear error when no client ID is configured', async () => {
    delete process.env['SHOPFLOOR_GITHUB_CLIENT_ID']
    await expect(startDeviceFlow()).rejects.toThrow('SHOPFLOOR_GITHUB_CLIENT_ID')
  })

  // ---- pollDeviceFlow ---------------------------------------------------------

  it('pollDeviceFlow() returns pending on authorization_pending', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ error: 'authorization_pending' }) })
    )
    expect(await pollDeviceFlow('dc-1')).toEqual({ status: 'pending' })
  })

  it('pollDeviceFlow() returns slow_down with the new interval', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ error: 'slow_down', interval: 10 }) })
    )
    expect(await pollDeviceFlow('dc-1')).toEqual({ status: 'slow_down', interval: 10 })
  })

  it('pollDeviceFlow() returns expired on expired_token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ error: 'expired_token' }) })
    )
    expect(await pollDeviceFlow('dc-1')).toEqual({ status: 'expired' })
  })

  it('pollDeviceFlow() saves the token and returns success on access_token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ access_token: 'gho_abc123' }) })
    )
    expect(await pollDeviceFlow('dc-1')).toEqual({ status: 'success' })
    expect(await isGithubConnected()).toBe(true)
  })

  it('pollDeviceFlow() returns a typed error for an unrecognized error code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ error: 'access_denied' }) })
    )
    expect(await pollDeviceFlow('dc-1')).toEqual({ status: 'error', message: 'access_denied' })
  })

  // ---- token lifecycle -------------------------------------------------------

  it('isGithubConnected() is false with no stored token, true after one is saved', async () => {
    expect(await isGithubConnected()).toBe(false)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ access_token: 'gho_abc123' }) })
    )
    await pollDeviceFlow('dc-1')
    expect(await isGithubConnected()).toBe(true)
  })

  it('clearGithubToken() disconnects the account', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ access_token: 'gho_abc123' }) })
    )
    await pollDeviceFlow('dc-1')
    expect(await isGithubConnected()).toBe(true)
    clearGithubToken()
    expect(await isGithubConnected()).toBe(false)
  })

  // ---- createPullRequest -----------------------------------------------------

  describe('createPullRequest', () => {
    it('throws a not_connected GithubOutputError when no token is stored', async () => {
      await expect(
        createPullRequest({ repo: 'owner/repo', title: 't', body: 'b', head: 'feature', base: 'main' })
      ).rejects.toThrow(GithubOutputError)
    })

    it('calls the GitHub pulls API and returns the URL/number on success', async () => {
      await saveGithubToken('gho_abc123')
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 201,
        json: async () => ({ html_url: 'https://github.com/owner/repo/pull/5', number: 5 })
      })
      vi.stubGlobal('fetch', fetchMock)

      const result = await createPullRequest({
        repo: 'owner/repo',
        title: 'My PR',
        body: 'Closes #3',
        head: 'feature',
        base: 'main'
      })

      expect(result).toEqual({ url: 'https://github.com/owner/repo/pull/5', number: 5 })
      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('https://api.github.com/repos/owner/repo/pulls')
      expect(options.headers.Authorization).toBe('Bearer gho_abc123')
      expect(JSON.parse(options.body)).toEqual({
        title: 'My PR',
        body: 'Closes #3',
        head: 'feature',
        base: 'main'
      })
    })

    it('throws an invalid_token GithubOutputError on a 401 response', async () => {
      await saveGithubToken('gho_expired')
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }))

      await expect(
        createPullRequest({ repo: 'owner/repo', title: 't', body: 'b', head: 'feature', base: 'main' })
      ).rejects.toThrow(GithubOutputError)
    })

    it('throws an api_error GithubOutputError on other failure responses', async () => {
      await saveGithubToken('gho_abc123')
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({ ok: false, status: 422, text: async () => 'Validation failed' })
      )

      await expect(
        createPullRequest({ repo: 'owner/repo', title: 't', body: 'b', head: 'feature', base: 'main' })
      ).rejects.toThrow(/422/)
    })
  })

  // ---- listOpenIssues ---------------------------------------------------------

  describe('listOpenIssues', () => {
    it('throws a not_connected GithubOutputError when no token is stored', async () => {
      await expect(listOpenIssues('owner/repo')).rejects.toThrow(GithubOutputError)
    })

    it('returns open issues, excluding pull requests', async () => {
      await saveGithubToken('gho_abc123')
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => [
            { number: 1, title: 'Bug report', body: 'Steps to reproduce', html_url: 'https://github.com/o/r/issues/1' },
            { number: 2, title: 'A pull request', body: null, html_url: 'https://github.com/o/r/pull/2', pull_request: {} }
          ]
        })
      )

      const issues = await listOpenIssues('owner/repo')
      expect(issues).toEqual([
        { number: 1, title: 'Bug report', body: 'Steps to reproduce', url: 'https://github.com/o/r/issues/1', labels: [] }
      ])
    })

    it('searches by text and label', async () => {
      await saveGithubToken('gho_abc123')
      const found = { number: 3, title: 'Crash', body: null, html_url: 'u', labels: [{ name: 'bug' }] }
      const fetchMock = vi.fn().mockImplementation(async (url: string) => ({ ok: true, json: async () => (url.includes('/search/') ? { items: [found] } : [found]) }))
      vi.stubGlobal('fetch', fetchMock)
      const asked = (): URL => new URL(fetchMock.mock.lastCall?.[0] as string)

      expect(await listOpenIssues('o/r', { text: ' crash repo:else ', label: 'good first' })).toEqual([{ number: 3, title: 'Crash', body: '', url: 'u', labels: ['bug'] }])
      expect(asked().pathname).toBe('/search/issues')
      expect(asked().searchParams.get('q')).toBe('repo:o/r is:issue is:open label:"good first" crash repo else')

      expect(await listOpenIssues('o/r', { text: ' ', label: 'bug' })).toHaveLength(1)
      expect(asked().pathname).toBe('/repos/o/r/issues')
      expect(Object.fromEntries(asked().searchParams)).toEqual({ per_page: '50', state: 'open', labels: 'bug' })
    })
  })

  // ---- listOpenPullRequests ---------------------------------------------------

  describe('listOpenPullRequests', () => {
    it('throws a not_connected GithubOutputError when no token is stored', async () => {
      await expect(listOpenPullRequests('owner/repo')).rejects.toThrow(GithubOutputError)
    })

    it('returns open pull requests', async () => {
      await saveGithubToken('gho_abc123')
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => [
            {
              number: 5,
              title: 'Add feature',
              body: 'Does a thing',
              html_url: 'https://github.com/o/r/pull/5',
              draft: false,
              user: { login: 'octocat' },
              head: { ref: 'feature', sha: 'abc123' },
              base: { ref: 'main' }
            }
          ]
        })
      )

      const prs = await listOpenPullRequests('owner/repo')
      expect(prs).toEqual([
        {
          number: 5,
          title: 'Add feature',
          body: 'Does a thing',
          url: 'https://github.com/o/r/pull/5',
          author: 'octocat',
          draft: false,
          headRef: 'feature',
          headSha: 'abc123',
          baseRef: 'main'
        }
      ])
    })

    it('throws an invalid_token GithubOutputError on a 401 response', async () => {
      await saveGithubToken('gho_expired')
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }))
      await expect(listOpenPullRequests('owner/repo')).rejects.toThrow(GithubOutputError)
    })
  })

  // ---- getPullRequestDiff ------------------------------------------------------

  describe('getPullRequestDiff', () => {
    it('throws a not_connected GithubOutputError when no token is stored', async () => {
      await expect(getPullRequestDiff('owner/repo', 5)).rejects.toThrow(GithubOutputError)
    })

    it('returns the per-file diff list', async () => {
      await saveGithubToken('gho_abc123')
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [
          {
            filename: 'src/foo.ts',
            status: 'modified',
            additions: 3,
            deletions: 1,
            changes: 4,
            patch: '@@ -1,1 +1,3 @@\n+added line'
          },
          {
            filename: 'assets/logo.png',
            status: 'modified',
            additions: 0,
            deletions: 0,
            changes: 0
          }
        ]
      })
      vi.stubGlobal('fetch', fetchMock)

      const files = await getPullRequestDiff('owner/repo', 5)
      expect(files).toEqual([
        {
          filename: 'src/foo.ts',
          status: 'modified',
          additions: 3,
          deletions: 1,
          changes: 4,
          patch: '@@ -1,1 +1,3 @@\n+added line'
        },
        { filename: 'assets/logo.png', status: 'modified', additions: 0, deletions: 0, changes: 0, patch: null }
      ])
      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('https://api.github.com/repos/owner/repo/pulls/5/files?per_page=100&page=1')
    })

    it('throws a not_found GithubOutputError on a 404 response', async () => {
      await saveGithubToken('gho_abc123')
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, text: async () => '' }))

      await expect(getPullRequestDiff('owner/repo', 999)).rejects.toThrow(GithubOutputError)
      try {
        await getPullRequestDiff('owner/repo', 999)
      } catch (err) {
        expect(err).toBeInstanceOf(GithubOutputError)
        expect((err as InstanceType<typeof GithubOutputError>).reason).toBe('not_found')
      }
    })
  })

  // ---- comments on lines ------------------------------------------------------

  describe('comments on the lines of a pull request', () => {
    const answer = {
      id: 99, path: 'src/foo.ts', line: 10, start_line: 8, side: 'RIGHT', body: 'nit', user: { login: 'dana' },
      created_at: '2026-01-02T03:04:05Z', html_url: 'https://github.com/o/r/pull/5#discussion_r99'
    }
    const comment = {
      id: 99, replyTo: null, path: 'src/foo.ts', line: 10, startLine: 8, side: 'RIGHT', body: 'nit', author: 'dana',
      createdAt: Date.UTC(2026, 0, 2, 3, 4, 5), url: 'https://github.com/o/r/pull/5#discussion_r99'
    }
    const place = { path: 'src/foo.ts', line: 10, side: 'RIGHT' as const, start: { line: 8, side: 'LEFT' as const }, commitSha: 'seen' }
    const sent = (fetchMock: ReturnType<typeof vi.fn>): [string, unknown] => {
      const [url, options] = fetchMock.mock.calls[0] as [string, { body: string }]
      return [url, JSON.parse(options.body)]
    }

    it('need an account', async () => {
      await expect(postPullRequestReviewComment('owner/repo', 5, { place, body: 'nit' })).rejects.toThrow('not connected')
      await expect(listPullRequestReviewComments('owner/repo', 5)).rejects.toThrow('not connected')
    })

    it('go on the lines of the version that was read', async () => {
      await saveGithubToken('gho_abc123')
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => answer })
      vi.stubGlobal('fetch', fetchMock)
      expect(await postPullRequestReviewComment('owner/repo', 5, { place, body: 'nit' })).toEqual(comment)
      expect(sent(fetchMock)).toEqual([
        'https://api.github.com/repos/owner/repo/pulls/5/comments',
        { body: 'nit', commit_id: 'seen', path: 'src/foo.ts', line: 10, side: 'RIGHT', start_line: 8, start_side: 'LEFT' }
      ])
    })

    it('can be a reply', async () => {
      await saveGithubToken('gho_abc123')
      const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...answer, id: 100, in_reply_to_id: 99 }) })
      vi.stubGlobal('fetch', fetchMock)
      expect(await postPullRequestReviewComment('owner/repo', 5, { place: { replyTo: 99 }, body: 'done' })).toMatchObject({ id: 100, replyTo: 99 })
      expect(sent(fetchMock)).toEqual(['https://api.github.com/repos/owner/repo/pulls/5/comments/99/replies', { body: 'done' }])
    })

    it('say why GitHub refused', async () => {
      await saveGithubToken('gho_abc123')
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 422, text: async () => '{"message":"Validation Failed","errors":[{"message":"line must be part of the diff"}]}' }))
      await expect(postPullRequestReviewComment('owner/repo', 5, { place, body: 'nit' })).rejects.toThrow('422 Validation Failed line must be part of the diff')
    })

    it('are read page by page', async () => {
      await saveGithubToken('gho_abc123')
      const pages = [Array.from({ length: 100 }, (_, id) => ({ ...answer, id })), [{ ...answer, line: null }]]
      const fetchMock = vi.fn().mockImplementation(async (url: string) => ({ ok: true, json: async () => pages[Number(new URL(url).searchParams.get('page')) - 1] }))
      vi.stubGlobal('fetch', fetchMock)
      const comments = await listPullRequestReviewComments('owner/repo', 5)
      expect(comments).toHaveLength(101)
      expect(comments[100]).toEqual({ ...comment, line: null })
    })
  })

  // ---- submitPullRequestReview --------------------------------------------------

  describe('submitPullRequestReview', () => {
    it('throws a not_connected GithubOutputError when no token is stored', async () => {
      await expect(
        submitPullRequestReview('owner/repo', 5, { event: 'APPROVE' })
      ).rejects.toThrow(GithubOutputError)
    })

    it('posts the review event and returns the result', async () => {
      await saveGithubToken('gho_abc123')
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id: 42, state: 'APPROVED', html_url: 'https://github.com/o/r/pull/5#pullrequestreview-42' })
      })
      vi.stubGlobal('fetch', fetchMock)

      const result = await submitPullRequestReview('owner/repo', 5, { event: 'APPROVE', body: 'LGTM' })
      expect(result).toEqual({ id: 42, state: 'APPROVED', url: 'https://github.com/o/r/pull/5#pullrequestreview-42' })

      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('https://api.github.com/repos/owner/repo/pulls/5/reviews')
      expect(JSON.parse(options.body)).toEqual({ event: 'APPROVE', body: 'LGTM' })
    })

    it('throws an invalid_token GithubOutputError on a 403 response', async () => {
      await saveGithubToken('gho_abc123')
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }))

      await expect(
        submitPullRequestReview('owner/repo', 5, { event: 'REQUEST_CHANGES', body: 'Please fix X' })
      ).rejects.toThrow(GithubOutputError)
    })
  })

  // ---- mergePullRequest -----------------------------------------------------------

  describe('mergePullRequest', () => {
    it('throws a not_connected GithubOutputError when no token is stored', async () => {
      await expect(mergePullRequest('owner/repo', 5)).rejects.toThrow(GithubOutputError)
    })

    it('merges using the default method when none is given', async () => {
      await saveGithubToken('gho_abc123')
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ merged: true, sha: 'mergesha', message: 'Pull Request successfully merged' })
      })
      vi.stubGlobal('fetch', fetchMock)

      const result = await mergePullRequest('owner/repo', 5)
      expect(result).toEqual({ merged: true, sha: 'mergesha', message: 'Pull Request successfully merged' })

      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('https://api.github.com/repos/owner/repo/pulls/5/merge')
      expect(options.method).toBe('PUT')
      expect(JSON.parse(options.body)).toEqual({ merge_method: 'merge' })
    })

    it('passes the requested merge method through', async () => {
      await saveGithubToken('gho_abc123')
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ merged: true, sha: 'mergesha', message: 'ok' })
      })
      vi.stubGlobal('fetch', fetchMock)

      await mergePullRequest('owner/repo', 5, { method: 'squash' })
      const [, options] = fetchMock.mock.calls[0]
      expect(JSON.parse(options.body)).toEqual({ merge_method: 'squash' })
    })

    it('throws a merge_conflict GithubOutputError on a 405 (not mergeable) response', async () => {
      await saveGithubToken('gho_abc123')
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({ ok: false, status: 405, text: async () => 'Pull Request is not mergeable' })
      )

      await expect(mergePullRequest('owner/repo', 5)).rejects.toThrow(GithubOutputError)
      try {
        await mergePullRequest('owner/repo', 5)
      } catch (err) {
        expect(err).toBeInstanceOf(GithubOutputError)
        expect((err as InstanceType<typeof GithubOutputError>).reason).toBe('merge_conflict')
      }
    })

    it('throws a merge_conflict GithubOutputError on a 409 (sha mismatch) response', async () => {
      await saveGithubToken('gho_abc123')
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({ ok: false, status: 409, text: async () => 'Head branch was modified' })
      )

      await expect(mergePullRequest('owner/repo', 5)).rejects.toThrow(GithubOutputError)
    })
  })

  // ---- getCommitCheckRuns ---------------------------------------------------------

  describe('getCommitCheckRuns', () => {
    it('throws a not_connected GithubOutputError when no token is stored', async () => {
      await expect(getCommitCheckRuns('owner/repo', 'abc123')).rejects.toThrow(GithubOutputError)
    })

    it('returns the name/status/conclusion for each check run', async () => {
      await saveGithubToken('gho_abc123')
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          check_runs: [
            { name: 'build', status: 'completed', conclusion: 'success' },
            { name: 'lint', status: 'completed', conclusion: 'failure' },
            { name: 'tests', status: 'in_progress', conclusion: null }
          ]
        })
      })
      vi.stubGlobal('fetch', fetchMock)

      const runs = await getCommitCheckRuns('owner/repo', 'abc123')
      expect(runs).toEqual([
        { name: 'build', status: 'completed', conclusion: 'success' },
        { name: 'lint', status: 'completed', conclusion: 'failure' },
        { name: 'tests', status: 'in_progress', conclusion: null }
      ])

      const [url] = fetchMock.mock.calls[0]
      expect(url).toBe('https://api.github.com/repos/owner/repo/commits/abc123/check-runs?per_page=100')
    })

    it('throws a not_found GithubOutputError on a 404 response', async () => {
      await saveGithubToken('gho_abc123')
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, text: async () => '' }))

      await expect(getCommitCheckRuns('owner/repo', 'missing-sha')).rejects.toThrow(GithubOutputError)
    })

    it('throws an invalid_token GithubOutputError on a 401 response', async () => {
      await saveGithubToken('gho_abc123')
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }))

      await expect(getCommitCheckRuns('owner/repo', 'abc123')).rejects.toThrow(GithubOutputError)
    })
  })

  // ---- getDeploymentStatuses -------------------------------------------------------

  describe('getDeploymentStatuses', () => {
    it('throws a not_connected GithubOutputError when no token is stored', async () => {
      await expect(getDeploymentStatuses('owner/repo', 'abc123')).rejects.toThrow(GithubOutputError)
    })

    it('fetches the latest status for each deployment at the ref', async () => {
      await saveGithubToken('gho_abc123')
      const fetchMock = vi.fn().mockImplementation((url: string) => {
        if (url === 'https://api.github.com/repos/owner/repo/deployments?ref=abc123&per_page=50') {
          return Promise.resolve({
            ok: true,
            json: async () => [
              { id: 1, environment: 'production' },
              { id: 2, environment: 'staging' }
            ]
          })
        }
        if (url === 'https://api.github.com/repos/owner/repo/deployments/1/statuses?per_page=1') {
          return Promise.resolve({ ok: true, json: async () => [{ state: 'success' }] })
        }
        if (url === 'https://api.github.com/repos/owner/repo/deployments/2/statuses?per_page=1') {
          return Promise.resolve({ ok: true, json: async () => [{ state: 'failure' }] })
        }
        throw new Error(`unexpected url: ${url}`)
      })
      vi.stubGlobal('fetch', fetchMock)

      const statuses = await getDeploymentStatuses('owner/repo', 'abc123')
      expect(statuses).toEqual([
        { environment: 'production', state: 'success' },
        { environment: 'staging', state: 'failure' }
      ])
    })

    it('defaults to pending when a deployment has no statuses yet', async () => {
      await saveGithubToken('gho_abc123')
      const fetchMock = vi.fn().mockImplementation((url: string) => {
        if (url.includes('/deployments?ref=')) {
          return Promise.resolve({ ok: true, json: async () => [{ id: 1, environment: 'production' }] })
        }
        return Promise.resolve({ ok: true, json: async () => [] })
      })
      vi.stubGlobal('fetch', fetchMock)

      const statuses = await getDeploymentStatuses('owner/repo', 'abc123')
      expect(statuses).toEqual([{ environment: 'production', state: 'pending' }])
    })

    it('throws an invalid_token GithubOutputError on a 401 response from the deployments list', async () => {
      await saveGithubToken('gho_abc123')
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }))

      await expect(getDeploymentStatuses('owner/repo', 'abc123')).rejects.toThrow(GithubOutputError)
    })
  })

  // ---- getPullRequestChecksSummary --------------------------------------------------

  describe('getPullRequestChecksSummary', () => {
    it('throws a not_connected GithubOutputError when no token is stored', async () => {
      await expect(getPullRequestChecksSummary('owner/repo', 5)).rejects.toThrow(GithubOutputError)
    })

    it('resolves the head SHA once, then combines check-runs and deployment statuses', async () => {
      await saveGithubToken('gho_abc123')
      const fetchMock = vi.fn().mockImplementation((url: string) => {
        if (url === 'https://api.github.com/repos/owner/repo/pulls/5') {
          return Promise.resolve({ ok: true, json: async () => ({ head: { sha: 'headsha123' } }) })
        }
        if (url === 'https://api.github.com/repos/owner/repo/commits/headsha123/check-runs?per_page=100') {
          return Promise.resolve({
            ok: true,
            json: async () => ({ check_runs: [{ name: 'build', status: 'completed', conclusion: 'success' }] })
          })
        }
        if (url === 'https://api.github.com/repos/owner/repo/deployments?ref=headsha123&per_page=50') {
          return Promise.resolve({ ok: true, json: async () => [{ id: 1, environment: 'production' }] })
        }
        if (url === 'https://api.github.com/repos/owner/repo/deployments/1/statuses?per_page=1') {
          return Promise.resolve({ ok: true, json: async () => [{ state: 'success' }] })
        }
        throw new Error(`unexpected url: ${url}`)
      })
      vi.stubGlobal('fetch', fetchMock)

      const summary = await getPullRequestChecksSummary('owner/repo', 5)
      expect(summary).toEqual({
        headSha: 'headsha123',
        checkRuns: [{ name: 'build', status: 'completed', conclusion: 'success' }],
        deploymentStatuses: [{ environment: 'production', state: 'success' }],
        hasFailure: false
      })

      // Only one PR lookup, no matter how many check-runs/deployment calls follow.
      const prLookups = fetchMock.mock.calls.filter(([url]) => url === 'https://api.github.com/repos/owner/repo/pulls/5')
      expect(prLookups).toHaveLength(1)
    })

    it('sets hasFailure when a check run concludes in failure', async () => {
      await saveGithubToken('gho_abc123')
      const fetchMock = vi.fn().mockImplementation((url: string) => {
        if (url === 'https://api.github.com/repos/owner/repo/pulls/5') {
          return Promise.resolve({ ok: true, json: async () => ({ head: { sha: 'headsha123' } }) })
        }
        if (url.includes('/check-runs')) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ check_runs: [{ name: 'lint', status: 'completed', conclusion: 'failure' }] })
          })
        }
        if (url.includes('/deployments?ref=')) {
          return Promise.resolve({ ok: true, json: async () => [] })
        }
        throw new Error(`unexpected url: ${url}`)
      })
      vi.stubGlobal('fetch', fetchMock)

      const summary = await getPullRequestChecksSummary('owner/repo', 5)
      expect(summary.hasFailure).toBe(true)
    })

    it('sets hasFailure when a deployment is in a failed state', async () => {
      await saveGithubToken('gho_abc123')
      const fetchMock = vi.fn().mockImplementation((url: string) => {
        if (url === 'https://api.github.com/repos/owner/repo/pulls/5') {
          return Promise.resolve({ ok: true, json: async () => ({ head: { sha: 'headsha123' } }) })
        }
        if (url.includes('/check-runs')) {
          return Promise.resolve({ ok: true, json: async () => ({ check_runs: [] }) })
        }
        if (url.includes('/deployments?ref=')) {
          return Promise.resolve({ ok: true, json: async () => [{ id: 1, environment: 'production' }] })
        }
        if (url.includes('/statuses')) {
          return Promise.resolve({ ok: true, json: async () => [{ state: 'error' }] })
        }
        throw new Error(`unexpected url: ${url}`)
      })
      vi.stubGlobal('fetch', fetchMock)

      const summary = await getPullRequestChecksSummary('owner/repo', 5)
      expect(summary.hasFailure).toBe(true)
    })

    it('throws a not_found GithubOutputError when the PR lookup itself 404s', async () => {
      await saveGithubToken('gho_abc123')
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, text: async () => '' }))

      await expect(getPullRequestChecksSummary('owner/repo', 999)).rejects.toThrow(GithubOutputError)
    })
  })
})
