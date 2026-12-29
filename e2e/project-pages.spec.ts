import { expect } from '@playwright/test'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('project settings and grade history are reached by clicking', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const project = await page.evaluate(async (dir) => {
      const { id, name } = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${id}/tasks`
      return { id, name }
    }, projectDir)
    await page.getByTestId('project-bar').getByRole('button', { name: project.name }).click()
    await page.getByRole('menuitem', { name: 'Project settings' }).click()
    await expect(page.getByRole('heading', { name: /Settings/ })).toBeVisible()
    await expect(page.getByText('No grades yet for this project.')).toBeVisible()

    await page.getByRole('button', { name: 'Metrics' }).click()
    await page.getByRole('button', { name: 'Grade history' }).click()
    await expect(page.getByTestId('grade-history-empty')).toBeVisible()
    await page.getByRole('button', { name: 'Project settings' }).click()
    await expect(page.getByRole('button', { name: 'Run improvement now' })).toBeVisible()
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
