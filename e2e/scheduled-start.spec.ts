import { expect } from '@playwright/test'
import type { ElectronApplication } from '@playwright/test'
import { readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

/** Moves the clock of the main process, which decides when to start. */
async function setClock(app: ElectronApplication, time: number): Promise<void> {
  await app.evaluate((_electron, to) => {
    const store = globalThis as unknown as { realNow?: () => number }
    const real = (store.realNow ??= Date.now)
    const offset = to - real()
    Date.now = () => real() + offset
  }, time)
}

test('a schedule is set in the app, starts its pipeline, and asks about a missed start', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const file = path.join(projectDir, 'shopfloor.yaml')
    writeFileSync(
      file,
      `version: 1
project: { name: test-project, output: { mode: local } }
pipelines:
  nightly:
    steps:
      - { type: run-shell, name: only, command: echo checked }
`
    )
    const id = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      return project.id
    }, projectDir)
    const open = (hash: string): Promise<string> => page.evaluate((h) => (window.location.hash = h), hash)
    const tasks = (): Promise<string[]> =>
      page.evaluate(async (p) => (await window.shopfloor.tasks.list(p)).map((t) => t.title), id)

    await open(`#/projects/${id}/pipeline?pipeline=nightly`)
    const row = page.getByTestId(/^entry-point-/)
    await row.getByRole('button', { name: 'Edit' }).click()
    await row.getByLabel('Started by').selectOption('schedule')
    await row.getByLabel('Repeat').selectOption('day')
    await row.getByLabel('Time', { exact: true }).fill('09:00')
    await row.getByLabel('Time zone').selectOption('UTC')
    await row.getByLabel('Task').fill('Check the links')
    await row.getByRole('button', { name: 'Done' }).click()
    await expect(row).toContainText('Paused')
    await row.getByRole('button', { name: 'Turn on' }).click()
    await expect(row).toContainText('Next: ')
    await expect.poll(() => readFileSync(file, 'utf8')).toContain('task: Check the links')
    expect(readFileSync(file, 'utf8')).toMatch(/schedule: "?0 9 \* \* \*"?\n\s+timeZone: UTC/)

    // Long enough for the app to have seen that it is on.
    await page.waitForTimeout(6000)
    const nextNine = await page.evaluate(() => {
      const date = new Date()
      date.setUTCHours(9, 0, 0, 0)
      return date.getTime() > Date.now() + 10_000 ? date.getTime() : date.getTime() + 86_400_000
    })
    await setClock(electronApp, nextNine - 1000)
    await expect.poll(tasks, { timeout: 15000 }).toEqual(['Check the links'])

    // Three days later: too late to start by itself.
    await setClock(electronApp, nextNine + 3 * 86_400_000 + 3_600_000)
    await expect(row).toContainText('Missed 3 starts', { timeout: 15000 })
    expect(await tasks()).toHaveLength(1)

    await open('#/hub')
    await page.getByRole('button', { name: 'Skip: nightly' }).waitFor()
    await page.getByRole('button', { name: 'Run now: nightly' }).click()
    await expect(page.getByRole('button', { name: 'Run now: nightly' })).toHaveCount(0)
    await expect.poll(tasks).toHaveLength(2)

    await open(`#/projects/${id}/tasks`)
    await page.getByRole('option', { name: /Check the links/ }).first().click()
    await expect(page.getByTestId('run-started-by')).toHaveText(/^Started by a schedule, every day at 09:00/)
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
