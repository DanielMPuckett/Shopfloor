import { expect } from '@playwright/test'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('a person learns the Work board beside the Board, from Learn', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  const shot = async (name: string): Promise<void> => {
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/lesson-${name}.png` })
  }
  try {
    // Small enough for the lesson to go below the board, as on a small screen
    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(960, 640))
    await page.evaluate(async (dir) => {
      await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = '#/learn'
    }, projectDir)
    const listed = page.getByRole('region', { name: 'Tools', exact: true }).getByRole('listitem', { name: 'Follow a task across the Board' })
    await expect(listed).toContainText('0 of 5 steps')
    await shot('learn')
    await listed.getByRole('button').click()

    const lesson = page.getByRole('complementary', { name: 'Lesson' })
    await lesson.getByRole('button', { name: 'Next' }).click()
    await expect(lesson.getByRole('button', { name: 'Next' })).toBeDisabled()
    await page.getByLabel('New task').fill('Write a greeting')
    await page.getByLabel('New task').press('Enter')
    await expect(lesson.getByText('You did it')).toBeVisible()
    await shot('board')
    await lesson.getByRole('button', { name: 'Next' }).click()

    await page.getByRole('listitem', { name: 'Write a greeting' }).getByText('Write a greeting').click()
    await page.getByLabel('Description').fill('The app says hello')
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
    await expect(lesson.getByText('You did it')).toBeVisible()
    await page.reload()
    // Closed halfway: the step starts again, those before it don't
    await expect(lesson.getByText('Step 3 of 5')).toBeVisible()
    await lesson.getByRole('button', { name: 'Skip step' }).click()

    await page.getByRole('button', { name: 'Actions for Write a greeting' }).click()
    await page.getByRole('menuitem', { name: 'Move to Done' }).click()
    await expect(lesson.getByText('You did it')).toBeVisible()
    await lesson.getByRole('button', { name: 'Next' }).click()
    await lesson.getByRole('button', { name: 'Finish' }).click()
    await page.evaluate(() => (window.location.hash = '#/learn'))
    await expect(listed).toContainText('Finished')
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
