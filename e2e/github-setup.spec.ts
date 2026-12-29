import { expect } from '@playwright/test'
import { execFileSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { test } from './fixtures/electron'
import { fakeGithub, type FakeGithub } from './fixtures/fake-github'
import { createTempProject } from './fixtures/temp-project'

test('a local project gets a GitHub repository from its Review page', async ({ page, electronApp }) => {
  const home = mkdtempSync(path.join(tmpdir(), 'shopfloor-home-'))
  const { projectDir, cleanup } = await createTempProject()
  const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  let github: FakeGithub | undefined
  try {
    git(projectDir, 'remote', 'remove', 'origin')
    const { bare } = github = await fakeGithub(electronApp, home)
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
    github?.stop()
    await cleanup()
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
})
