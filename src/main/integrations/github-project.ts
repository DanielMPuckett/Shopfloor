import { execFile } from 'child_process'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { basename, join } from 'path'
import { promisify } from 'util'
import { isMap, parseDocument } from 'yaml'
import type { GithubProjectSetup } from '../../shared/ipc-types'
import { parseShopfloorYaml } from '../yaml/parser'
import {
  createRepository,
  getAccountLogin,
  getRepository,
  GithubOutputError,
  githubGitEnv,
  hasBranches,
  isBrowserSignInAvailable,
  isGithubConnected
} from './github'

// Connects one project to its GitHub repository: what Review shows before
// there is a repository to list pull requests from.

const execFileAsync = promisify(execFile)

async function git(projectPath: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', projectPath, ...args], {
    env: await githubGitEnv(),
    timeout: 5 * 60_000
  })
  return stdout.trim()
}

async function tryGit(projectPath: string, ...args: string[]): Promise<string | null> {
  return git(projectPath, ...args).catch(() => null)
}

/** What git itself said, without the command line that Node puts in front. */
function gitMessage(err: unknown): string {
  const stderr = (err as { stderr?: string }).stderr?.trim()
  return stderr ? stderr.split('\n').slice(-4).join('\n') : (err as Error).message
}

/** `owner/name` from what a person types or a git remote holds, or null when it isn't on GitHub. */
export function parseGithubRepo(input: string): string | null {
  const match =
    /^(?:(?:https?:\/\/(?:[^@/]+@)?(?:www\.)?|ssh:\/\/git@|git@|git:\/\/)?github\.com(?::\d+)?[/:])?([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(
      input.trim()
    )
  return match ? `${match[1]}/${match[2]}` : null
}

async function getOrigin(projectPath: string): Promise<{ url: string; repo: string | null } | null> {
  const url = await tryGit(projectPath, 'config', '--get', 'remote.origin.url')
  if (!url) return null
  // A bare `folder/name` is a local path here, not a GitHub repository.
  return { url: url.replace(/\/\/[^@/]+@/, '//'), repo: /github\.com/i.test(url) ? parseGithubRepo(url) : null }
}

export async function getGithubProjectSetup(projectPath: string): Promise<GithubProjectSetup> {
  const [account, origin, head] = await Promise.all([
    getAccount(),
    getOrigin(projectPath),
    tryGit(projectPath, 'rev-parse', '--verify', 'HEAD')
  ])
  const { config } = readConfig(projectPath)
  return {
    ...account,
    browserSignIn: isBrowserSignInAvailable(),
    repo: config?.integrations?.github?.repo ?? null,
    originUrl: origin?.url ?? null,
    originRepo: origin?.repo ?? null,
    hasCommits: head != null,
    opensPullRequests: config?.project.output.mode === 'pr',
    suggestedName: basename(projectPath).replace(/[^\w.-]+/g, '-')
  }
}

async function getAccount(): Promise<{ connected: boolean; login: string | null }> {
  if (!(await isGithubConnected())) return { connected: false, login: null }
  try {
    return { connected: true, login: await getAccountLogin() }
  } catch (err) {
    // Only GitHub's own refusal means signing in again; being offline doesn't.
    return { connected: !(err instanceof GithubOutputError && err.reason === 'invalid_token'), login: null }
  }
}

function readConfig(projectPath: string): ReturnType<typeof parseShopfloorYaml> {
  const yamlPath = join(projectPath, 'shopfloor.yaml')
  if (!existsSync(yamlPath)) return { config: null, errors: [{ line: 1, column: 1, message: 'The file is missing.' }] }
  return parseShopfloorYaml(readFileSync(yamlPath, 'utf8'))
}

/** Edits the file in place, so that its comments and other settings stay. */
function saveRepo(projectPath: string, repo: string, openPullRequests: boolean): void {
  const yamlPath = join(projectPath, 'shopfloor.yaml')
  const doc = parseDocument(readFileSync(yamlPath, 'utf8'))
  const set = (path: string[], value: string): void => {
    for (let depth = 1; depth < path.length; depth++) {
      const parent = path.slice(0, depth)
      if (!isMap(doc.getIn(parent))) doc.setIn(parent, doc.createNode({}))
    }
    doc.setIn(path, value)
  }
  set(['integrations', 'github', 'repo'], repo)
  if (openPullRequests) set(['project', 'output', 'mode'], 'pr')
  writeFileSync(yamlPath, String(doc), 'utf8')
}

async function assertReady(projectPath: string): Promise<void> {
  const { config, errors } = readConfig(projectPath)
  if (!config || errors.length > 0) {
    throw new Error(`shopfloor.yaml can't be read: ${errors[0]?.message ?? 'parse failed'}`)
  }
  if ((await tryGit(projectPath, 'rev-parse', '--verify', 'HEAD')) == null) {
    throw new Error('This project has no commits yet. Commit its files first.')
  }
}

/** Uses a repository that is already on GitHub, and adds it as `origin` when the project has none. */
export async function connectGithubRepo(
  projectPath: string,
  input: string,
  openPullRequests: boolean
): Promise<void> {
  const name = parseGithubRepo(input)
  if (name == null) throw new Error('Enter the repository as owner/name, or paste its GitHub address.')
  await assertReady(projectPath)
  const repo = await getRepository(name)

  const origin = await getOrigin(projectPath)
  const pushesHere = origin == null || origin.repo?.toLowerCase() === repo.fullName.toLowerCase()
  if (!pushesHere && openPullRequests) {
    throw new Error(
      `This project pushes to ${origin.repo ?? origin.url}, so Shopfloor can't open its pull requests in ${repo.fullName}.`
    )
  }

  if (pushesHere) {
    if (origin == null) await git(projectPath, 'remote', 'add', 'origin', repo.cloneUrl)
    try {
      if (!(await hasBranches(repo.fullName))) await pushFirstBranch(projectPath)
      else if (origin == null) await fetchSharedHistory(projectPath, repo.fullName, repo.defaultBranch)
    } catch (err) {
      if (origin == null) await tryGit(projectPath, 'remote', 'remove', 'origin')
      throw err
    }
  }
  saveRepo(projectPath, repo.fullName, openPullRequests)
}

/** A pull request needs a branch to go into, so an empty repository gets the current one. */
async function pushFirstBranch(projectPath: string): Promise<void> {
  const branch = await tryGit(projectPath, 'symbolic-ref', '--short', 'HEAD')
  if (branch == null) throw new Error('This project is not on a branch. Switch to one first.')
  try {
    await git(projectPath, 'push', '--set-upstream', 'origin', branch)
  } catch (err) {
    throw new Error(`Couldn't push ${branch} to GitHub: ${gitMessage(err)}`)
  }
  await tryGit(projectPath, 'remote', 'set-head', 'origin', branch)
}

async function fetchSharedHistory(projectPath: string, repo: string, defaultBranch: string): Promise<void> {
  try {
    await git(projectPath, 'fetch', 'origin')
  } catch (err) {
    throw new Error(`Couldn't read ${repo}: ${gitMessage(err)}`)
  }
  if ((await tryGit(projectPath, 'merge-base', 'HEAD', `origin/${defaultBranch}`)) == null) {
    throw new Error(`${repo} holds a different project: it shares no commits with this one.`)
  }
  await tryGit(projectPath, 'remote', 'set-head', 'origin', defaultBranch)
}

/** Creates a repository in the person's account and pushes the current branch to it. */
export async function createGithubRepo(
  projectPath: string,
  name: string,
  isPrivate: boolean,
  openPullRequests: boolean
): Promise<void> {
  await assertReady(projectPath)
  const origin = await getOrigin(projectPath)
  if (origin != null) throw new Error(`This project already pushes to ${origin.repo ?? origin.url}.`)

  const repo = await createRepository(name, isPrivate)
  // Added here and not by connectGithubRepo, which would take it away again
  // after a failed push. Kept, a second try finds the new repository.
  await git(projectPath, 'remote', 'add', 'origin', repo.cloneUrl)
  try {
    await connectGithubRepo(projectPath, repo.fullName, openPullRequests)
  } catch (err) {
    throw new Error(`${repo.fullName} was created on GitHub. ${(err as Error).message}`)
  }
}
