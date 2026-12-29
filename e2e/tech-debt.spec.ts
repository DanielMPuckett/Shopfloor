import { expect } from '@playwright/test'
import { writeFileSync } from 'fs'
import path from 'path'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('a project’s code problems, their trend and a failed check', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  // What a linter would write
  const lint = (rules: string[]): void => {
    const messages = rules.map((ruleId, i) => ({ line: i + 1, severity: (i % 2) + 1, ruleId, message: `Breaks ${ruleId}` }))
    writeFileSync(path.join(projectDir, 'lint.cjs'), `console.log(${JSON.stringify(JSON.stringify([{ filePath: path.join(projectDir, 'src', 'app.js'), messages }]))}); process.exitCode = 1`)
  }
  try {
    writeFileSync(path.join(projectDir, 'package.json'), '{}')
    await page.evaluate(async (dir) => {
      const { id } = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${id}/tasks`
    }, projectDir)
    const bar = page.getByTestId('project-bar')
    await bar.getByRole('button', { name: 'Tech debt' }).click()
    await expect(page.getByText('Not checked yet.')).toBeVisible()
    await page.getByRole('button', { name: 'Change the checks' }).click()
    await page.getByLabel('Command for javascript').fill('node lint.cjs')
    await page.getByRole('button', { name: 'Save' }).first().click()
    await expect(page.getByText('Saved')).toBeVisible()

    await bar.getByRole('button', { name: 'Tech debt' }).click()
    const check = page.getByRole('button', { name: 'Check now' })
    lint(['no-undef', 'eqeqeq', 'no-empty'])
    await check.click()
    await expect(page.getByText('Breaks eqeqeq')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('src/app.js:2')).toBeVisible()

    lint(['no-undef'])
    await check.click()
    await expect(page.getByText('Breaks eqeqeq')).toBeHidden({ timeout: 20_000 })
    await expect(page.getByRole('table', { name: 'Problems at each check' }).getByRole('row')).toHaveCount(3)

    writeFileSync(path.join(projectDir, 'lint.cjs'), "console.error('No configuration found'); process.exitCode = 2")
    await check.click()
    await expect(page.getByText('Check failed')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('No configuration found')).toBeVisible()
    await expect(page.getByText('Breaks no-undef')).toBeVisible()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/tech-debt.png` })
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
