import { expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('files and pipeline text can be edited without the internet', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const requests: string[] = []
    page.on('request', (request) => {
      if (/^(https?|wss?):/.test(request.url())) requests.push(request.url())
    })
    await electronApp.evaluate(({ session }) =>
      session.defaultSession.enableNetworkEmulation({ offline: true })
    )
    const read = (file: string): string => readFileSync(path.join(projectDir, file), 'utf8')
    writeFileSync(path.join(projectDir, 'notes.ts'), 'const first = 1\n')

    const id = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      return project.id
    }, projectDir)
    const open = (hash: string): Promise<string> => page.evaluate((h) => (window.location.hash = h), hash)
    const editor = page.locator('.monaco-editor').first()

    await open(`#/projects/${id}/code`)
    await page.getByText('notes.ts', { exact: true }).click()
    await expect(editor).toContainText('const first = 1')
    await editor.getByText('first').dblclick()
    await page.keyboard.type('second')
    await page.keyboard.press('ControlOrMeta+S')
    await expect.poll(() => read('notes.ts')).toBe('const second = 1\n')

    // The pipeline as text: a mistake is refused with its line, and a good edit shows on the flowchart.
    await open(`#/projects/${id}/pipeline`)
    await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Code' }).click()
    await expect(editor).toContainText('tinyllama')
    const before = read('shopfloor.yaml')
    // Typed at the end of the first line, `version: 1`.
    await editor.locator('.view-lines').click()
    await page.keyboard.press('ControlOrMeta+Home')
    await page.keyboard.press('End')
    await page.keyboard.type('7')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('unsupported version: 17')).toBeVisible()
    expect(read('shopfloor.yaml')).toBe(before)

    await page.getByRole('button', { name: 'Undo my changes' }).click()
    await editor.getByText('verify').dblclick()
    await page.keyboard.type('typed')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => read('shopfloor.yaml')).toContain('name: typed')
    await page.getByRole('button', { name: 'Flow', exact: true }).click()
    await expect(page.getByRole('button', { name: /^typed, / })).toBeVisible()

    expect(requests).toEqual([])
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('the app closes while a terminal is open', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  const appProcess = electronApp.process()
  try {
    await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/code`
    }, projectDir)
    await page.waitForTimeout(1000)
    // An error in the main process opens a dialog that waits for an answer, so the app would stay.
    const closed = electronApp.close().then(() => true)
    expect(await Promise.race([closed, new Promise((resolve) => setTimeout(() => resolve(false), 10_000))])).toBe(true)
  } finally {
    appProcess.kill()
    await cleanup()
  }
})
