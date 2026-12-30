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

test('a person splits a goal and sees its first task move by itself', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/board?lesson=work-board-split-goal`
    }, projectDir)
    const lesson = page.getByRole('complementary', { name: 'Lesson' })
    const next = async (): Promise<void> => {
      await expect(lesson.getByText('You did it')).toBeVisible({ timeout: 30_000 })
      await lesson.getByRole('button', { name: 'Next' }).click()
    }
    const card = (name: string): ReturnType<typeof page.getByRole> => page.getByRole('listitem', { name })
    const dialog = page.getByRole('dialog')
    await lesson.getByRole('button', { name: 'Next' }).click()
    for (const title of ['Look at the page on a phone', 'Make the page', 'Write the greeting']) {
      await page.getByLabel('New task').fill(title)
      await page.getByLabel('New task').press('Enter')
      await expect(card(title)).toBeVisible()
    }
    await next()
    await card('Make the page').getByText('Make the page').click()
    await dialog.getByLabel('Task to link').selectOption('Write the greeting')
    await dialog.getByRole('button', { name: 'Add link' }).click()
    await expect(dialog.getByRole('listitem', { name: 'Write the greeting' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(card('Make the page')).toContainText('Blocked by Write the greeting')
    await next()
    await card('Write the greeting').getByText('Write the greeting').click()
    await dialog.getByLabel('Description').fill('Visitors read a friendly line first')
    await dialog.getByLabel('What must be true').fill('greeting.txt says hello')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await next()
    await lesson.getByRole('button', { name: 'Add the pipeline' }).click()
    await next()
    await card('Write the greeting').getByText('Write the greeting').click()
    await dialog.getByRole('combobox', { name: 'Pipeline' }).click()
    await page.getByRole('option', { name: /greeting/ }).click()
    await dialog.getByRole('button', { name: 'Start' }).click()
    await expect(page.getByRole('region', { name: 'Running' }).getByText('Write the greeting')).toBeVisible()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/lesson-running.png` })
    await next()
    await expect(page.getByRole('region', { name: 'In review' }).getByText('Write the greeting')).toBeVisible({ timeout: 30_000 })
    await next()
    await card('Write the greeting').getByText('Write the greeting').click()
    await expect(page.getByText('greeting.txt').first()).toBeVisible()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/lesson-run.png` })
    await page.goBack()
    await page.getByRole('button', { name: 'Actions for Write the greeting' }).click()
    await page.getByRole('menuitem', { name: 'Details' }).click()
    await dialog.getByLabel('greeting.txt says hello', { exact: true }).check()
    await dialog.getByRole('button', { name: 'Save' }).click()
    await page.getByRole('button', { name: 'Actions for Write the greeting' }).click()
    await page.getByRole('menuitem', { name: 'Move to Done' }).click()
    await next()
    await expect(card('Make the page')).not.toContainText('Blocked')
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/lesson-end.png` })
    await lesson.getByRole('button', { name: 'Finish' }).click()
    await expect(lesson.getByText('You finished this lesson.')).toBeVisible()
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
