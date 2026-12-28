import { expect } from '@playwright/test'
import { readFileSync } from 'fs'
import path from 'path'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('edits to steps are saved, without a false conflict', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const yaml = (): string => readFileSync(path.join(projectDir, 'shopfloor.yaml'), 'utf8')
    const conflict = page.getByText('was edited on disk')
    const id = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      return project.id
    }, projectDir)
    const open = (hash: string): Promise<string> => page.evaluate((h) => (window.location.hash = h), hash)

    await open(`#/projects/${id}/pipeline`)
    await page.getByText('generate', { exact: true }).click()
    await page.locator('input[value="ollama/tinyllama"]').fill('ollama/first')
    await expect.poll(yaml).toContain('ollama/first')

    await page.getByRole('button', { name: 'Add Step' }).click()
    await page.getByText('Human Gate').click()
    await expect.poll(yaml).toContain('human-gate')

    // Opening the builder again used to make its own next save look like someone else's edit.
    await open('#/hub')
    await expect(page.getByRole('button', { name: 'Add Step' })).toHaveCount(0)
    await open(`#/projects/${id}/pipeline`)
    await page.getByText('generate', { exact: true }).click()
    await page.locator('input[value="ollama/first"]').fill('ollama/second')
    await expect.poll(yaml).toContain('ollama/second')
    await page.waitForTimeout(1000)
    await expect(conflict).toHaveCount(0)
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
