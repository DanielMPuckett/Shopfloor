import { expect } from '@playwright/test'
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { test } from './fixtures/electron-app'

// Everything a person does from a new project to an approved change, on screen.
// No file is edited by hand.
test('from a new project to an approved change', async ({ page, electronApp }) => {
  test.setTimeout(120_000)
  const documents = mkdtempSync(path.join(tmpdir(), 'shopfloor-documents-'))
  const git = (...args: string[]): string =>
    execFileSync('git', ['-C', path.join(documents, 'Shopfloor', 'journey'), ...args], { encoding: 'utf8' }).trim()
  try {
    await electronApp.evaluate(({ app }, dir) => app.setPath('documents', dir), documents)

    await test.step('create a project with a starter pipeline', async () => {
      await page.getByRole('button', { name: 'Start a new one' }).click()
      await page.getByRole('textbox', { name: 'New project name' }).fill('journey')
      await page.getByRole('button', { name: 'Create', exact: true }).click()
      await page.getByRole('button', { name: 'Skip' }).click()
      for (let step = 0; step < 3; step++) await page.getByRole('button', { name: 'Next' }).click()
      await page.getByRole('radio', { name: 'Write and review' }).check()
      await page.getByRole('combobox', { name: 'Model' }).click()
      await page.getByRole('option', { name: 'tinyllama' }).click()
      await page.getByRole('button', { name: 'Create project' }).click()
      await expect(page.getByTestId('task-title-input')).toBeVisible()
    })

    await test.step('add a rule', async () => {
      await page.getByRole('button', { name: 'Pipelines' }).click()
      await page.getByRole('button', { name: /^write, / }).click()
      const rules = page.getByRole('region', { name: 'Rules' })
      await rules.getByRole('button', { name: 'Add rule' }).click()
      // The agent is told this too: without it, the work is graded D and the run stops.
      await rules.getByLabel('In your words').fill('Write hello, friend. Manners must be graded A or better')
      await rules.getByLabel('In your words').press('Tab')
      await expect(rules.getByLabel('Graded on')).toHaveValue('overall')
      await rules.getByLabel('Graded on').fill('manners')
      await rules.getByRole('button', { name: 'Save rule' }).click()
      await expect(rules.getByRole('button', { name: /^Change rule/ })).toBeVisible()
    })

    const card = (column: string): ReturnType<typeof page.getByRole> =>
      page.getByRole('region', { name: column, exact: true }).getByRole('listitem', { name: 'Greet the reader' })

    await test.step('start a task from the board', async () => {
      await page.getByRole('button', { name: 'Board', exact: true }).click()
      await page.getByLabel('New task').fill('Greet the reader')
      await page.getByLabel('New task').press('Enter')
      await page.getByRole('button', { name: 'Actions for Greet the reader' }).click()
      await page.getByRole('menuitem', { name: /^Start/ }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Start' }).click()
      await expect(card('Needs you')).toBeVisible({ timeout: 30_000 })
    })

    await test.step('approve the result', async () => {
      await card('Needs you').getByText('Greet the reader').click()
      await page.getByRole('button', { name: 'Approve', exact: true }).first().click()
      await expect(page.getByText('Run complete', { exact: true }).first()).toBeVisible({ timeout: 30_000 })
      await expect(page.getByTestId('run-files')).toContainText('hello.txt (added)')
    })

    await test.step('check the change in Git', async () => {
      const branch = git('branch', '--list', 'shopfloor/*', '--format=%(refname:short)')
      expect(git('diff', '--name-only', `HEAD...${branch}`)).toBe('hello.txt')
      expect(git('show', `${branch}:hello.txt`)).toBe('hello, friend')
      // Only the rule from before, which nobody committed yet
      expect(git('status', '--porcelain')).toBe('M shopfloor.yaml')
    })

    await test.step('see it as done on the board', async () => {
      await page.getByRole('button', { name: 'Board', exact: true }).click()
      await expect(card('In review')).toBeVisible()
      await page.getByRole('button', { name: 'Actions for Greet the reader' }).click()
      await page.getByRole('menuitem', { name: 'Move to Done' }).click()
      await expect(card('Done')).toBeVisible()
    })
  } finally {
    await electronApp.close()
    rmSync(documents, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
})
