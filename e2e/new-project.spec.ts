import { expect, type Page } from '@playwright/test'
import { execFileSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { test } from './fixtures/electron-app'

/** Goes through setup as a person would, up to the choice of pipeline. */
async function createProject(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Start a new one' }).click()
  await page.getByRole('textbox', { name: 'New project name' }).fill(name)
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('button', { name: 'Skip' }).click()
  for (let step = 0; step < 3; step++) await page.getByRole('button', { name: 'Next' }).click()
}

async function submitTask(page: Page): Promise<void> {
  await page.getByTestId('task-title-input').fill('Say hello')
  await page.getByTestId('task-description-input').fill('Write hello.txt')
  await page.getByTestId('task-description-input').press('Control+Enter')
}

for (const kind of ['Write and test', 'Write and review'] as const) {
  test(`a new project finishes its first task: ${kind}`, async ({ page, electronApp }) => {
    const documents = mkdtempSync(path.join(tmpdir(), 'shopfloor-documents-'))
    const project = path.join(documents, 'Shopfloor', 'first')
    try {
      await electronApp.evaluate(({ app }, dir) => app.setPath('documents', dir), documents)
      await createProject(page, 'first')

      await page.getByRole('radio', { name: kind }).check()
      await page.getByRole('combobox', { name: 'Model' }).click()
      await page.getByRole('option', { name: 'tinyllama' }).click()
      await expect(page.getByText('Ready', { exact: true })).toBeVisible()
      const create = page.getByRole('button', { name: 'Create project' })
      if (kind === 'Write and test') {
        await expect(create).toBeDisabled()
        await page.getByLabel('Test command').fill(`node -e "require('fs').accessSync('hello.txt')"`)
      }
      await create.click()

      await submitTask(page)
      if (kind === 'Write and review') {
        await expect(page.getByText('Keep these changes?').first()).toBeVisible({ timeout: 20_000 })
        await page.getByRole('button', { name: 'Approve', exact: true }).first().click()
      }
      await expect(page.getByText('Run complete', { exact: true }).first()).toBeVisible({ timeout: 20_000 })
      await expect(page.getByTestId('run-files')).toContainText('hello.txt (added)')
      const git = (...args: string[]): string => execFileSync('git', ['-C', project, ...args], { encoding: 'utf8' }).trim()
      expect(git('status', '--porcelain')).toBe('')
      expect(git('show', `${git('branch', '--list', 'shopfloor/*', '--format=%(refname:short)')}:hello.txt`)).toBe('hello')
      expect(readFileSync(path.join(project, 'shopfloor.yaml'), 'utf8')).toContain('ollama/tinyllama')
    } finally {
      await electronApp.close()
      rmSync(documents, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    }
  })
}
