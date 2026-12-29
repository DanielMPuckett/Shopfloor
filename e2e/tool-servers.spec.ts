import { expect } from '@playwright/test'
import { readFileSync } from 'fs'
import path from 'path'
import { test } from './fixtures/electron-app'
import { createTempProject } from './fixtures/temp-project'

const SERVER = path.join(process.cwd(), 'src/shared/testing/tool-server.cjs')

test('a tool server is added, tested, given to a step and called', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const id = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/pipeline`
      return project.id
    }, projectDir)
    const dialog = page.getByRole('dialog')
    const command = dialog.getByRole('textbox', { name: 'Command' })

    await page.getByRole('button', { name: /^generate, / }).click()
    await page.getByRole('button', { name: 'Add tool' }).click()
    await page.getByRole('menuitem', { name: 'New tool server…' }).click()
    await dialog.getByRole('textbox', { name: 'Name' }).fill('words')
    await command.fill('no-such-program-here')
    await dialog.getByRole('button', { name: 'Test' }).click()
    await expect(dialog.getByRole('alert')).toContainText('The program was not found on this computer.')
    await command.fill(`node "${SERVER}" otter`)
    await dialog.getByRole('button', { name: 'Test' }).click()
    await expect(dialog.getByText('It works, with 3 tools')).toBeVisible()
    await expect(dialog.getByRole('list', { name: 'Tools' })).toContainText('Tells the secret word')
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/tool-server.png` })
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('list', { name: 'Tools of this step' })).toContainText('words')
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/tool-step.png` })
    await expect.poll(() => readFileSync(path.join(projectDir, 'shopfloor.yaml'), 'utf8')).toMatch(/mcp_servers:\s*\n\s*- words[\s\S]*\nmcp_servers:\n {2}words:\n {4}command: node/)

    const run = async (title: string): Promise<void> => {
      await page.evaluate((project) => (window.location.hash = `#/projects/${project}/tasks`), id)
      await page.getByTestId('task-title-input').fill(title)
      await page.getByTestId('task-description-input').fill('Ask the server')
      await page.getByTestId('task-description-input').press('Control+Enter')
    }
    await run('Find the word')
    await expect(page.getByRole('button', { name: 'Run again' })).toBeVisible({ timeout: 30000 })
    // Also after leaving the page: what the tools answered, and the picture.
    await page.reload()
    await page.getByRole('option', { name: /Find the word/ }).click()
    await page.getByRole('button', { name: 'Log of generate' }).click()
    await expect(page.getByText('The word is otter')).toBeVisible()
    await expect(page.getByRole('img', { name: 'image-1.png' })).toHaveJSProperty('naturalWidth', 1)

    await page.evaluate((project) => (window.location.hash = `#/projects/${project}/settings`), id)
    const servers = page.getByRole('region', { name: 'Tool servers' })
    await expect(servers.getByText('words', { exact: true })).toBeVisible()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/tool-settings.png` })
    await servers.getByRole('button', { name: 'Remove words' }).click()
    await expect(servers.getByText('words', { exact: true })).toHaveCount(0)
    await run('Find it again')
    await expect(page.getByTestId('run-error')).toContainText('This step uses the tool server "words", which this project doesn\'t have.', { timeout: 30000 })
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
