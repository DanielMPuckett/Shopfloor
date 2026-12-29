import { expect } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { test } from './fixtures/electron'
import { fakeGithub, type FakeGithub } from './fixtures/fake-github'
import { createTempProject } from './fixtures/temp-project'

test('comments on the lines of a pull request', async ({ page, electronApp }) => {
  const home = mkdtempSync(path.join(tmpdir(), 'shopfloor-home-'))
  const { projectDir, cleanup } = await createTempProject()
  let github: FakeGithub | undefined
  try {
    github = await fakeGithub(electronApp, home)
    const comments: object[] = [
      { id: 1, path: 'hello.js', line: 2, side: 'RIGHT', body: 'Is this polite?', user: { login: 'kim' }, created_at: new Date().toISOString(), html_url: '' }
    ]
    let refuse = true
    github.answers['GET /repos/dana/app/pulls/7/files'] = [
      { filename: 'hello.js', status: 'modified', additions: 2, deletions: 1, changes: 3, patch: "@@ -1,3 +1,4 @@\n // Greets\n-hi()\n+hello('dana')\n+wave()\n // End" }
    ]
    github.answers['GET /repos/dana/app/pulls/7/comments'] = comments
    github.answers['POST /repos/dana/app/pulls/7/comments'] = ({ body }: { body: object }) => {
      if (refuse) throw 502
      const added = { ...body, id: 2, user: { login: 'dana' }, created_at: new Date().toISOString(), html_url: '' }
      comments.push(added)
      return added
    }
    const yaml = path.join(projectDir, 'shopfloor.yaml')
    writeFileSync(yaml, readFileSync(yaml, 'utf8').replace('integrations: {}', 'integrations:\n  github:\n    repo: dana/app'))
    await page.evaluate(async (dir) => {
      await window.shopfloor.github.connectToken('good')
      const { id } = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${id}/review`
    }, projectDir)

    await page.getByTestId('pr-list-item-7').click()
    await expect(page.getByText('Is this polite?')).toBeVisible()

    await page.getByRole('button', { name: 'Comment on line 3' }).click()
    await page.getByRole('combobox', { name: 'First line' }).click()
    await page.getByRole('option', { name: 'removed line 2' }).click()
    await page.getByRole('textbox', { name: 'Comment on line 3' }).fill('One of these is enough')
    await page.getByRole('button', { name: 'Send' }).click()
    await expect(page.getByText(/^Not sent\./)).toBeVisible()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/review.png` })

    // It is still there after the app was somewhere else.
    await page.getByRole('button', { name: 'Metrics' }).click()
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByTestId('pr-list-item-7').click()
    await expect(page.getByRole('textbox', { name: 'Comment on line 3' })).toHaveValue('One of these is enough')
    refuse = false
    await page.getByRole('button', { name: 'Send again' }).click()
    await expect(page.getByRole('textbox', { name: 'Comment on line 3' })).toBeHidden()
    await expect(page.getByText('One of these is enough')).toBeVisible()
    expect(comments[1]).toMatchObject({ commit_id: 'abc', path: 'hello.js', line: 3, side: 'RIGHT', start_line: 2, start_side: 'LEFT' })
  } finally {
    await electronApp.close()
    github?.stop()
    await cleanup()
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
})
