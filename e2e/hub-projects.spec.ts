import path from 'path'
import { test, expect } from './fixtures/electron-app'
import { createTempProject } from './fixtures/temp-project'

test('the Hub lists every project and opens the one that is clicked', async ({ page, electronApp }) => {
  const first = await createTempProject()
  const second = await createTempProject()

  try {
    await page.evaluate(
      async (dirs) => {
        for (const dir of dirs) await window.shopfloor.projects.register(dir)
        window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      },
      [first.projectDir, second.projectDir]
    )
    await page.getByRole('button', { name: 'Hub', exact: true }).click()

    const projects = page.getByRole('region', { name: 'Projects' })
    await expect(projects.getByRole('listitem')).toHaveCount(2)
    await expect(page.getByText('Nothing needs you right now.')).toBeVisible()

    const name = path.basename(second.projectDir)
    await projects.getByRole('button', { name }).click()
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
    await expect(page.getByTestId('task-title-input')).toBeVisible()
  } finally {
    // Close the app first: Windows can't delete the project's open database.
    await electronApp.close()
    await first.cleanup()
    await second.cleanup()
  }
})
