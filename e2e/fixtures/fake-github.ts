import type { ElectronApplication } from '@playwright/test'
import { execFileSync } from 'child_process'
import { mkdirSync, writeFileSync } from 'fs'
import http from 'http'
import type { AddressInfo } from 'net'
import path from 'path'

export interface GithubRequest {
  method: string
  path: string
  query: URLSearchParams
  body: Record<string, unknown>
}

export interface FakeGithub {
  /** The repository dana/app that https://github.com/dana/app.git leads to. */
  bare: string
  requests: GithubRequest[]
  /**
   * What GitHub answers, by "METHOD /path": a value, or a function for one that
   * depends on the request. Throw a number to answer with that status.
   */
  answers: Record<string, unknown>
  stop: () => void
}

export const PULL = {
  number: 7,
  title: 'Add a greeting',
  body: '',
  html_url: '',
  draft: false,
  user: { login: 'dana' },
  head: { ref: 'greeting', sha: 'abc' },
  base: { ref: 'main' }
}

/**
 * Answers GitHub's API with a server on this computer, keeps the token in
 * memory, and points https://github.com/ at a local folder for git. The token
 * "good" is accepted.
 */
export async function fakeGithub(app: ElectronApplication, home: string): Promise<FakeGithub> {
  const bare = path.join(home, 'remotes', 'dana', 'app.git')
  mkdirSync(bare, { recursive: true })
  execFileSync('git', ['init', '-q', '--bare', bare])
  const gitConfig = path.join(home, 'gitconfig')
  const remotes = path.join(home, 'remotes').replace(/\\/g, '/')
  writeFileSync(
    gitConfig,
    `[url "file://${remotes.startsWith('/') ? '' : '/'}${remotes}/"]\n\tinsteadOf = https://github.com/\n`
  )

  const repo = { full_name: 'dana/app', clone_url: 'https://github.com/dana/app.git', default_branch: 'main' }
  const requests: GithubRequest[] = []
  const answers: Record<string, unknown> = {
    'GET /user': { login: 'dana' },
    'POST /user/repos': repo,
    'GET /repos/dana/app': repo,
    'GET /repos/dana/app/pulls': [PULL]
  }
  const server = http.createServer((req, res) => {
    let text = ''
    req.on('data', (chunk: Buffer) => (text += chunk.toString()))
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const request = { method: req.method ?? 'GET', path: url.pathname, query: url.searchParams, body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>) }
      requests.push(request)
      let status = req.headers.authorization === 'Bearer good' ? 200 : 401
      let answer: unknown = {}
      if (status === 200) {
        try {
          answer = answers[`${request.method} ${request.path}`] ?? []
          if (typeof answer === 'function') answer = (answer as (r: GithubRequest) => unknown)(request)
        } catch (thrown) {
          if (typeof thrown !== 'number') throw thrown
          status = thrown
          answer = { message: 'The fake GitHub refused this' }
        }
      }
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(answer))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  await app.evaluate(
    ({ safeStorage }, { home, gitConfig, port }) => {
      Object.assign(process.env, { HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: gitConfig })
      safeStorage.getSelectedStorageBackend = () => 'gnome_libsecret'
      safeStorage.isAsyncEncryptionAvailable = async () => true
      safeStorage.encryptStringAsync = async (text) => Buffer.from(text)
      safeStorage.decryptStringAsync = async (data) => ({ result: data.toString(), shouldReEncrypt: false })
      const realFetch = globalThis.fetch
      globalThis.fetch = (input, init) => realFetch(String(input).replace('https://api.github.com', `http://127.0.0.1:${port}`), init)
    },
    { home, gitConfig, port: (server.address() as AddressInfo).port }
  )
  return { bare, requests, answers, stop: () => { server.closeAllConnections(); server.close() } }
}
