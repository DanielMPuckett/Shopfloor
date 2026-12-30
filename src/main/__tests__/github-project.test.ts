import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, string>()
vi.mock('../providers/keychain', () => ({
  saveCredential: (key: string, value: string) => store.set(key, value),
  loadCredential: (key: string) => store.get(key) ?? null,
  clearCredential: (key: string) => store.delete(key)
}))

import { connectWithToken, githubGitEnv, isGithubConnected, saveGithubToken } from '../integrations/github'
import {
  connectGithubRepo,
  createGithubRepo,
  getGithubProjectSetup,
  parseGithubRepo
} from '../integrations/github-project'

// Real git, with https://github.com/ pointed at a folder of bare repositories,
// and a stand-in for GitHub's API that looks at the same folder.

let root: string
let remotes: string
let project: string
let requests: string[]
let login: Response | null

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()
}

function commit(cwd: string, file: string): void {
  writeFileSync(join(cwd, file), file)
  git(cwd, 'add', file)
  git(cwd, 'commit', '-qm', file)
}

function makeRemote(fullName: string): string {
  const dir = join(remotes, `${fullName}.git`)
  mkdirSync(dir, { recursive: true })
  git(dir, 'init', '-q', '--bare', '-b', 'main')
  return dir
}

function savedYaml(): string {
  return readFileSync(join(project, 'shopfloor.yaml'), 'utf8')
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })

function repoJson(fullName: string): object {
  return { full_name: fullName, clone_url: `https://github.com/${fullName}.git`, default_branch: 'main' }
}

async function fakeGithub(url: string, init?: RequestInit): Promise<Response> {
  const path = url.replace('https://api.github.com', '')
  requests.push(`${init?.method ?? 'GET'} ${path}`)
  if (path === '/user') return login ?? json({ login: 'dana' })
  if (path === '/user/repos') {
    const { name } = JSON.parse(init?.body as string) as { name: string }
    if (existsSync(join(remotes, 'dana', `${name}.git`))) return json({}, 422)
    makeRemote(`dana/${name}`)
    return json(repoJson(`dana/${name}`), 201)
  }
  const [, fullName, rest] = /^\/repos\/([^/]+\/[^/]+)(.*)$/.exec(path) ?? []
  const dir = join(remotes, `${fullName}.git`)
  if (!existsSync(dir)) return json({}, 404)
  if (rest === '') return json(repoJson(fullName))
  return json(git(dir, 'branch', '--format=%(refname:short)').split('\n').filter(Boolean))
}

beforeEach(async () => {
  store.clear()
  await saveGithubToken('token')
  requests = []
  login = null
  root = mkdtempSync(join(tmpdir(), 'shopfloor-github-'))
  remotes = join(root, 'remotes')
  project = join(root, 'my project')
  mkdirSync(remotes)
  mkdirSync(project)

  const config = join(root, 'gitconfig')
  const base = `file://${remotes.startsWith('/') ? '' : '/'}${remotes.replace(/\\/g, '/')}/`
  writeFileSync(config, `[user]\n\tname = Test\n\temail = test@example.com\n[url "${base}"]\n\tinsteadOf = https://github.com/\n`)
  vi.stubEnv('GIT_CONFIG_GLOBAL', config)
  vi.stubGlobal('fetch', vi.fn(fakeGithub))

  git(project, 'init', '-q', '-b', 'main')
  writeFileSync(
    join(project, 'shopfloor.yaml'),
    'version: 1\n# Keep me\nproject:\n  name: x\n  output:\n    mode: branch\npipelines: {}\nintegrations:\n  github:\n    repo: null\n'
  )
  commit(project, 'a.txt')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

describe('parseGithubRepo', () => {
  it.each([
    ['dana/app', 'dana/app'],
    [' https://github.com/dana/app.git ', 'dana/app'],
    ['https://www.github.com/dana/app/', 'dana/app'],
    ['https://user:secret@github.com/dana/my.app', 'dana/my.app'],
    ['git@github.com:dana/app.git', 'dana/app'],
    ['ssh://git@github.com/dana/app', 'dana/app'],
    ['github.com/dana/app', 'dana/app'],
    ['https://gitlab.com/dana/app', null],
    ['https://github.com/dana', null],
    ['dana', null]
  ])('reads %s', (input, expected) => {
    expect(parseGithubRepo(input)).toBe(expected)
  })
})

describe('getGithubProjectSetup', () => {
  it('describes a local project without a remote', async () => {
    expect(await getGithubProjectSetup(project)).toEqual({
      connected: true,
      login: 'dana',
      browserSignIn: false,
      repo: null,
      originUrl: null,
      originRepo: null,
      hasCommits: true,
      opensPullRequests: false,
      suggestedName: 'my-project'
    })
  })

  it('finds the GitHub repository a project already pushes to, without its password', async () => {
    git(project, 'remote', 'add', 'origin', 'https://dana:secret@github.com/dana/app.git')
    expect(await getGithubProjectSetup(project)).toMatchObject({
      originUrl: 'https://github.com/dana/app.git',
      originRepo: 'dana/app'
    })
  })

  it("doesn't take a local folder for a GitHub repository", async () => {
    git(project, 'remote', 'add', 'origin', 'folder/app')
    expect(await getGithubProjectSetup(project)).toMatchObject({ originUrl: 'folder/app', originRepo: null })
  })

  it('asks to sign in again only when GitHub refuses the token', async () => {
    login = json({}, 401)
    expect(await getGithubProjectSetup(project)).toMatchObject({ connected: false })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')))
    expect(await getGithubProjectSetup(project)).toMatchObject({ connected: true, login: null })
  })
})

describe('createGithubRepo', () => {
  it('creates the repository, pushes the branch and saves it', async () => {
    await createGithubRepo(project, 'app', true, true)
    expect(git(join(remotes, 'dana/app.git'), 'rev-parse', 'main')).toBe(git(project, 'rev-parse', 'HEAD'))
    expect(git(project, 'symbolic-ref', 'refs/remotes/origin/HEAD')).toBe('refs/remotes/origin/main')
    expect(savedYaml()).toContain('repo: dana/app')
    expect(savedYaml()).toContain('mode: pr')
    expect(savedYaml()).toContain('# Keep me')
  })

  it('leaves the output alone when pull requests are not wanted', async () => {
    await createGithubRepo(project, 'app', true, false)
    expect(savedYaml()).toContain('mode: branch')
  })

  it('creates nothing for a project without commits', async () => {
    rmSync(join(project, '.git'), { recursive: true, force: true, maxRetries: 5 })
    await expect(createGithubRepo(project, 'app', true, true)).rejects.toThrow('no commits')
    expect(requests).toEqual([])
  })

  it('can be finished after a failed push', async () => {
    const hook = join(project, '.git', 'hooks', 'pre-push')
    mkdirSync(join(project, '.git', 'hooks'), { recursive: true })
    writeFileSync(hook, '#!/bin/sh\necho nope >&2\nexit 1\n', { mode: 0o755 })
    await expect(createGithubRepo(project, 'app', true, true)).rejects.toThrow(/dana\/app was created on GitHub.*nope/s)
    expect(savedYaml()).toContain('repo: null')

    rmSync(hook)
    const { originRepo } = await getGithubProjectSetup(project)
    await connectGithubRepo(project, originRepo ?? '', true)
    expect(savedYaml()).toContain('repo: dana/app')
  })

  it('says when the name is taken', async () => {
    makeRemote('dana/app')
    await expect(createGithubRepo(project, 'app', true, true)).rejects.toThrow('already have a repository')
    expect(git(project, 'remote')).toBe('')
  })
})

describe('connectGithubRepo', () => {
  it('uses the remote the project already has', async () => {
    git(makeRemote('dana/app'), 'config', 'x.y', 'z')
    git(project, 'remote', 'add', 'origin', 'https://github.com/dana/app.git')
    git(project, 'push', '-q', 'origin', 'main')
    await connectGithubRepo(project, 'https://github.com/dana/app', true)
    expect(savedYaml()).toContain('repo: dana/app')
  })

  it('adds the remote for a repository with the same history', async () => {
    const remote = makeRemote('dana/app')
    git(project, 'push', '-q', remote, 'main')
    commit(project, 'b.txt')
    await connectGithubRepo(project, 'dana/app', true)
    expect(git(project, 'config', 'remote.origin.url')).toBe('https://github.com/dana/app.git')
    expect(git(remote, 'rev-parse', 'main')).toBe(git(project, 'rev-parse', 'HEAD~1'))
  })

  it('refuses a repository with another history, and changes nothing', async () => {
    const other = join(root, 'other')
    mkdirSync(other)
    git(other, 'init', '-q', '-b', 'main')
    commit(other, 'z.txt')
    git(other, 'push', '-q', makeRemote('dana/app'), 'main')
    await expect(connectGithubRepo(project, 'dana/app', true)).rejects.toThrow('different project')
    expect(git(project, 'remote')).toBe('')
    expect(savedYaml()).toContain('repo: null')
  })

  it("doesn't promise pull requests when the project pushes elsewhere", async () => {
    makeRemote('dana/app')
    git(project, 'remote', 'add', 'origin', 'https://gitlab.com/dana/app.git')
    await expect(connectGithubRepo(project, 'dana/app', true)).rejects.toThrow('pushes to https://gitlab.com')
    await connectGithubRepo(project, 'dana/app', false)
    expect(savedYaml()).toContain('repo: dana/app')
  })

  it('says when the account cannot open the repository', async () => {
    await expect(connectGithubRepo(project, 'dana/none', true)).rejects.toThrow('GitHub has no dana/none')
  })

  it('works with a file that has no integrations yet', async () => {
    makeRemote('dana/app')
    writeFileSync(join(project, 'shopfloor.yaml'), 'version: 1\nproject:\n  name: x\npipelines: {}\nintegrations:\n')
    await connectGithubRepo(project, 'dana/app', true)
    expect(await getGithubProjectSetup(project)).toMatchObject({ repo: 'dana/app', opensPullRequests: true })
  })
})

describe('the account', () => {
  it('saves a token only when GitHub accepts it', async () => {
    store.clear()
    login = json({}, 401)
    await expect(connectWithToken('bad')).rejects.toThrow("doesn't accept")
    await expect(connectWithToken('two\nlines')).rejects.toThrow("doesn't accept")
    expect(await isGithubConnected()).toBe(false)
    login = null
    await connectWithToken(' good ')
    expect(await isGithubConnected()).toBe(true)
  })

  it('gives git the token for github.com only, after settings already in the environment', async () => {
    vi.stubEnv('GIT_CONFIG_COUNT', '1')
    vi.stubEnv('GIT_CONFIG_KEY_0', 'a.b')
    vi.stubEnv('GIT_CONFIG_VALUE_0', 'c')
    const env = { ...(await githubGitEnv()) }
    const read = (url: string): string => {
      try {
        return execFileSync('git', ['config', '--get-urlmatch', 'http.extraheader', url], { env, encoding: 'utf8' }).trim()
      } catch {
        return ''
      }
    }
    expect(read('https://github.com/dana/app')).toBe('Authorization: Basic eC1hY2Nlc3MtdG9rZW46dG9rZW4=')
    expect(read('https://example.com/dana/app')).toBe('')
  })
})
