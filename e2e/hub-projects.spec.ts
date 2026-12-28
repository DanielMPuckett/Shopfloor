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

test('a task started from the Hub runs in the chosen project', async ({ page, electronApp }) => {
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

    const start = page.getByRole('button', { name: 'Start task' })
    await expect(start).toBeDisabled()
    await page.getByRole('textbox', { name: 'What should be done?' }).fill('Say hello\nWrite it to a file.')

    // Not the one picked by default, so that the picker is what decides.
    const picker = page.getByRole('combobox', { name: 'Project' })
    const names = [first.projectDir, second.projectDir].map((dir) => path.basename(dir))
    const chosen = (await picker.textContent())?.includes(names[0]) === true ? names[1] : names[0]
    await picker.click()
    await page.getByRole('option', { name: chosen }).click()
    await start.click()

    await expect(page.getByRole('heading', { name: chosen, level: 1 })).toBeVisible()
    await expect(page.getByText('Say hello', { exact: true }).first()).toBeVisible()
    await expect(page.getByText('Run complete', { exact: true }).first()).toBeVisible({ timeout: 30000 })
  } finally {
    await electronApp.close()
    await first.cleanup()
    await second.cleanup()
  }
})
