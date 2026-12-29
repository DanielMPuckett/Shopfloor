import { expect } from '@playwright/test'
import { execFileSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { test } from './fixtures/electron'
import { fakeGithub, type FakeGithub } from './fixtures/fake-github'
import { createTempProject } from './fixtures/temp-project'

test('a run on a GitHub issue ends in a pull request that closes it', async ({ page, electronApp }) => {
  const home = mkdtempSync(path.join(tmpdir(), 'shopfloor-home-'))
  const { projectDir, cleanup } = await createTempProject()
  let github: FakeGithub | undefined
  try {
    github = await fakeGithub(electronApp, home)
    const { requests, answers, bare } = github
    const crash = { number: 123, title: 'Crash on start', body: 'It stops at once.', html_url: 'https://github.com/dana/app/issues/123', labels: [{ name: 'bug' }] }
    answers['GET /repos/dana/app/issues'] = [{ ...crash, number: 5, title: 'Something else' }, crash]
    answers['GET /repos/dana/app/labels'] = [{ name: 'bug' }]
    answers['GET /search/issues'] = { items: [crash] }
    answers['POST /repos/dana/app/pulls'] = { number: 8, html_url: 'https://github.com/dana/app/pull/8' }
    const pulls = (): Record<string, unknown>[] => requests.filter((r) => r.method === 'POST' && r.path.endsWith('/pulls')).map((r) => r.body)
    const branches = (): string[] => execFileSync('git', ['-C', bare, 'branch', '--format=%(refname:short)'], { encoding: 'utf8' }).split('\n').filter(Boolean)

    execFileSync('git', ['-C', projectDir, 'branch', '-M', 'main'])
    execFileSync('git', ['-C', projectDir, 'remote', 'set-url', 'origin', 'https://github.com/dana/app.git'])
    const yaml = path.join(projectDir, 'shopfloor.yaml')
    writeFileSync(
      yaml,
      readFileSync(yaml, 'utf8')
        .replace('mode: branch', 'mode: pr')
        .replace(/ {6}- type: invoke-model\n.*\n.*\n/, '')
        .replace('echo "done"', 'echo fixed > fix.txt')
        .replace('integrations: {}', 'integrations:\n  github:\n    repo: dana/app')
    )
    await page.evaluate(async (dir) => {
      await window.shopfloor.github.connectToken('good')
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/tasks`
    }, projectDir)

    await page.getByRole('button', { name: 'From GitHub Issue' }).click()
    await expect(page.getByTestId('github-issue-5')).toBeVisible()
    await page.getByRole('searchbox', { name: 'Search issues' }).fill('crash')
    await expect(page.getByTestId('github-issue-5')).toBeHidden()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/issues.png` })
    await page.getByTestId('github-issue-123').click()
    await expect(page.getByTestId('task-title-input')).toHaveValue('Crash on start')
    await expect(page.getByTestId('task-description-input')).toHaveValue('It stops at once.')
    await page.getByTestId('task-description-input').press('Control+Enter')

    const ended = page.getByRole('button', { name: 'Run again' })
    await expect(ended).toBeVisible({ timeout: 20000 })
    await expect.poll(pulls).toHaveLength(1)
    const [branch] = branches()
    expect(pulls()[0]).toMatchObject({ title: 'Crash on start', head: branch, base: 'main', body: expect.stringMatching(/\n\nCloses #123$/) })
    expect(execFileSync('git', ['-C', bare, 'show', `${branch}:fix.txt`], { encoding: 'utf8' }).trim()).toBe('fixed')
    await expect(page.getByRole('link', { name: 'Open pull request' })).toHaveAttribute('href', 'https://github.com/dana/app/pull/8')

    // Git can still push to this repository, so only the pull request is missing.
    await page.evaluate(() => window.shopfloor.github.disconnect())
    await ended.click()
    const reason = 'GitHub is not connected. Connect your GitHub account in Settings to create pull requests.'
    await expect(page.getByTestId('run-error')).toContainText(reason, { timeout: 20000 })
    await expect(page.getByText('Could not create the pull request')).toBeVisible()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/no-pull.png` })
    expect(pulls()).toHaveLength(1)
    expect(branches()).toHaveLength(2)
    await page.getByRole('button', { name: 'Open Settings' }).click()
    await expect(page).toHaveURL(/#\/settings/)
  } finally {
    await electronApp.close()
    github?.stop()
    await cleanup()
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
})
