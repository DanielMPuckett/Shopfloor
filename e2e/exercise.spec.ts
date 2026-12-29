import { expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { test } from './fixtures/electron-app'
import { createTempProject } from './fixtures/temp-project'

test('a finished run offers an exercise about its change, and nothing waits for it', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    // The page only shows the end of a run that it saw going, so this one waits for a person.
    const file = path.join(projectDir, 'shopfloor.yaml')
    const gate = '      - type: human-gate\n        name: look\n        prompt: Is it right?\n'
    writeFileSync(file, readFileSync(file, 'utf8').replace('environment: {}', `${gate}environment: {}`))

    const id = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/tasks`
      return project.id
    }, projectDir)
    await page.getByTestId('task-title-input').fill('Say hello')
    await page.getByTestId('task-description-input').fill('Write a greeting')
    await page.getByRole('button', { name: 'Submit Task' }).click()

    await page.getByRole('button', { name: 'Approve' }).click({ timeout: 20_000 })

    // The end of the run leaves you where you are.
    await page.getByRole('button', { name: 'Return to workspace' }).click({ timeout: 20_000 })
    await expect(page).toHaveURL(new RegExp(`/projects/${id}/tasks`))

    await page.getByRole('button', { name: 'Exercise', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Return the greeting' })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('+hello')).toBeVisible()
    await page.getByRole('button', { name: 'Check' }).click()
    await expect(page.getByText('It should return hello')).toBeVisible({ timeout: 20_000 })
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/exercise.png` })

    // Leaving halfway is fine, and it can be found again.
    await page.getByLabel('Your code').fill("module.exports = () => 'hello'")
    await page.getByRole('button', { name: 'More' }).click()
    await page.getByRole('menuitem', { name: 'Exercises' }).click()
    await page.getByRole('button', { name: /Return the greeting/ }).click()
    await page.getByRole('button', { name: 'Check' }).click()
    await expect(page.getByText('Done', { exact: true })).toBeVisible({ timeout: 20_000 })
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
