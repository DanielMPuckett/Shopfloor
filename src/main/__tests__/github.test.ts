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
    expect(isGithubConnected()).toBe(true)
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
    expect(isGithubConnected()).toBe(false)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ access_token: 'gho_abc123' }) })
    )
    await pollDeviceFlow('dc-1')
    expect(isGithubConnected()).toBe(true)
  })

  it('clearGithubToken() disconnects the account', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ access_token: 'gho_abc123' }) })
    )
    await pollDeviceFlow('dc-1')
    expect(isGithubConnected()).toBe(true)
    clearGithubToken()
    expect(isGithubConnected()).toBe(false)
  })

  // ---- createPullRequest -----------------------------------------------------

  describe('createPullRequest', () => {
    it('throws a not_connected GithubOutputError when no token is stored', async () => {
      await expect(
        createPullRequest({ repo: 'owner/repo', title: 't', body: 'b', head: 'feature', base: 'main' })
      ).rejects.toThrow(GithubOutputError)
    })

    it('calls the GitHub pulls API and returns the URL/number on success', async () => {
      saveGithubToken('gho_abc123')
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
      saveGithubToken('gho_expired')
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }))

      await expect(
        createPullRequest({ repo: 'owner/repo', title: 't', body: 'b', head: 'feature', base: 'main' })
      ).rejects.toThrow(GithubOutputError)
    })

    it('throws an api_error GithubOutputError on other failure responses', async () => {
      saveGithubToken('gho_abc123')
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
      saveGithubToken('gho_abc123')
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
        { number: 1, title: 'Bug report', body: 'Steps to reproduce', url: 'https://github.com/o/r/issues/1' }
      ])
    })
  })
})
