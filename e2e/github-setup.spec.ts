import { expect, type ElectronApplication } from '@playwright/test'
import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

/**
 * Answers GitHub's API inside the app, keeps the token in memory, and points
 * https://github.com/ at a local folder for git.
 */
async function fakeGithub(app: ElectronApplication, home: string): Promise<string> {
  const bare = path.join(home, 'remotes', 'dana', 'app.git')
  mkdirSync(bare, { recursive: true })
  execFileSync('git', ['init', '-q', '--bare', bare])
  const gitConfig = path.join(home, 'gitconfig')
  const remotes = path.join(home, 'remotes').replace(/\\/g, '/')
  writeFileSync(
    gitConfig,
    `[url "file://${remotes.startsWith('/') ? '' : '/'}${remotes}/"]\n\tinsteadOf = https://github.com/\n`
  )

  await app.evaluate(
    ({ safeStorage }, { home, gitConfig }) => {
      Object.assign(process.env, { HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: gitConfig })
      safeStorage.isEncryptionAvailable = () => true
      safeStorage.encryptString = (text) => Buffer.from(text)
      safeStorage.decryptString = (data) => data.toString()

      const realFetch = globalThis.fetch
      const repo = { full_name: 'dana/app', clone_url: 'https://github.com/dana/app.git', default_branch: 'main' }
      const pull = {
        number: 7,
        title: 'Add a greeting',
        body: '',
        html_url: '',
        draft: false,
        user: { login: 'dana' },
        head: { ref: 'greeting', sha: 'abc' },
        base: { ref: 'main' }
      }
      globalThis.fetch = async (input, init) => {
        const url = String(input)
        if (!url.startsWith('https://api.github.com')) return realFetch(input, init)
        const token = new Headers(init?.headers).get('authorization')
        if (token !== 'Bearer good') return new Response('{}', { status: 401 })
        const answers: Record<string, unknown> = {
          '/user': { login: 'dana' },
          '/user/repos': repo,
          '/repos/dana/app': repo,
          '/repos/dana/app/branches': [],
          '/repos/dana/app/pulls': [pull]
        }
        return new Response(JSON.stringify(answers[new URL(url).pathname] ?? []))
      }
    },
    { home, gitConfig }
  )
  return bare
}

test('a local project gets a GitHub repository from its Review page', async ({ page, electronApp }) => {
  const home = mkdtempSync(path.join(tmpdir(), 'shopfloor-home-'))
  const { projectDir, cleanup } = await createTempProject()
  const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  try {
    git(projectDir, 'remote', 'remove', 'origin')
    const bare = await fakeGithub(electronApp, home)
    const id = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      return project.id
    }, projectDir)
    await page.evaluate((hash) => (window.location.hash = hash), `#/projects/${id}/review`)

    await expect(page.getByRole('heading', { name: 'Set up GitHub' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Create and push' })).toBeDisabled()
    await page.getByLabel('GitHub token').fill('bad')
    await page.getByRole('button', { name: 'Connect account' }).click()
    await expect(page.getByRole('alert')).toHaveText("GitHub doesn't accept this token.")
    await page.getByLabel('GitHub token').fill('good')
    await page.getByRole('button', { name: 'Connect account' }).click()
    await expect(page.getByText('Connected as dana')).toBeVisible()

    await page.getByLabel('Name', { exact: true }).fill('app')
    await page.getByRole('button', { name: 'Create and push' }).click()

    await expect(page.getByTestId('pr-list-item-7')).toContainText('Add a greeting')
    const branch = git(projectDir, 'symbolic-ref', '--short', 'HEAD')
    expect(git(bare, 'rev-parse', branch)).toBe(git(projectDir, 'rev-parse', 'HEAD'))
    const yaml = readFileSync(path.join(projectDir, 'shopfloor.yaml'), 'utf8')
    expect(yaml).toContain('repo: dana/app')
    expect(yaml).toContain('mode: pr')
  } finally {
    // Close the app first: Windows can't delete the project's open database.
    await electronApp.close()
    await cleanup()
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
})
