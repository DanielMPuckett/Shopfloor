import { expect } from '@playwright/test'
import { execSync } from 'child_process'
import { readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('a run shows on its flowchart, and a person can take over a step', async ({ page, electronApp }) => {
  test.setTimeout(60000)
  const { projectDir, cleanup } = await createTempProject()
  try {
    const file = path.join(projectDir, 'shopfloor.yaml')
    const step = (name: string, command: string): string => `      - type: run-shell\n        name: ${name}\n        command: ${command}\n`
    writeFileSync(path.join(projectDir, 'wait.cjs'), 'setTimeout(() => {}, 120000)\n')
    execSync('git add wait.cjs && git commit -m wait', { cwd: projectDir, stdio: 'pipe' })
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace('environment: {}', `  slow:\n    steps:\n${step('long', 'node wait.cjs')}${step('after', 'echo after')}environment: {}`)
    )
    const id = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      return project.id
    }, projectDir)
    const open = (hash: string): Promise<string> => page.evaluate((h) => (window.location.hash = h), hash)
    const step$ = (name: string) => page.getByRole('button', { name: new RegExp(`^${name}, `) })
    const run = page.getByRole('region', { name: 'Run' })

    await open(`#/projects/${id}/pipeline`)
    await page.getByText('slow', { exact: true }).click()
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await page.getByLabel('What should it do?').fill('Wait for me')
    await page.getByRole('dialog').getByRole('button', { name: 'Run', exact: true }).click()
    await expect(step$('long')).toHaveAccessibleName(/Running/)
    await expect(run).toContainText('Wait for me')

    // The step stops, and the person works in the run's own copy.
    await run.getByRole('button', { name: 'Take over long' }).click()
    await expect(step$('long')).toHaveAccessibleName(/Needs you/)
    await run.getByRole('button', { name: 'Open the run’s copy' }).click()
    await expect(page).toHaveURL(/\/runs\/.+\/code/)
    const copy = await page.evaluate(async ([pid, rid]) => (await window.shopfloor.worktrees.getForRun(pid, rid))?.path, [
      id,
      /\/runs\/([^/]+)\/code/.exec(page.url())?.[1] ?? ''
    ])
    writeFileSync(path.join(copy ?? '', 'mine.txt'), 'by hand\n')

    // Coming back finds the run again.
    await open(`#/projects/${id}/pipeline`)
    await run.getByRole('button', { name: 'I did this step' }).click()
    await expect(step$('long')).toHaveAccessibleName(/Done by you/)
    await expect(step$('after')).toHaveAccessibleName(/Done/)
    await expect(run).toContainText('Done')

    // The run's own page says so too, and its work has the person's file.
    await run.getByRole('button', { name: 'Open run' }).click()
    await expect(page.getByText('Done by you')).toBeVisible()
    await expect(page.getByTestId('run-files')).toContainText('mine.txt')
    await page.getByRole('button', { name: /Show on flowchart/ }).click()
    await expect(step$('long')).toHaveAccessibleName(/Done by you/)
    await run.getByRole('button', { name: 'Close run' }).click()
    await expect(run).toHaveCount(0)
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
