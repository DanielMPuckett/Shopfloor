import { expect, type Page } from '@playwright/test'
import { test } from './fixtures/electron'

/** Replaces what is in the code editor that is showing. */
async function writeCode(page: Page, code: string): Promise<void> {
  await page.locator('.monaco-editor').first().click()
  await page.keyboard.press('ControlOrMeta+A')
  // Pasted, because the editor closes brackets while typing
  await page.evaluate((text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, code)
}

test('a course with a lesson, a quiz and a code task is made and played', async ({ page }) => {
  test.setTimeout(120_000)
  await page.getByRole('button', { name: 'Learn' }).click()
  await page.getByRole('button', { name: 'New course' }).click()
  await page.getByLabel('Course title').fill('Sums')

  await page.getByRole('button', { name: 'Add lesson' }).click()
  await page.getByLabel('Lesson title').fill('About adding')
  await page.getByRole('button', { name: 'Add text' }).click()
  await page.getByRole('textbox', { name: 'Text 1' }).fill('The + sign adds two numbers.')

  await page.getByRole('button', { name: 'Add lesson' }).click()
  await page.getByLabel('Lesson title').fill('A question')
  await page.getByRole('button', { name: 'Add quiz' }).click()
  await page.getByLabel('Text of question 1').fill('What is 1 + 2?')
  await page.getByLabel('Answer 1 of question 1', { exact: true }).fill('12')
  await page.getByLabel('Answer 2 of question 1', { exact: true }).fill('3')
  await page.getByLabel('Answer 2 of question 1 is right').check()

  await page.getByRole('button', { name: 'Add lesson' }).click()
  await page.getByLabel('Lesson title').fill('Write it')
  await page.getByRole('button', { name: 'Add code task' }).click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await writeCode(page, "if (require('./main.js')(1, 2) !== 3) { console.log('1 and 2 should make 3'); process.exit(1) }")
  await page.getByRole('button', { name: 'Test the check' }).click()
  await expect(page.getByText('The check does not accept the solution')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Solution', exact: true }).click()
  await writeCode(page, 'module.exports = (a, b) => a + b')
  await page.getByRole('button', { name: 'Test the check' }).click()
  await expect(page.getByText('The check accepts the solution')).toBeVisible({ timeout: 30_000 })
  if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/builder.png` })

  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByText('The + sign adds two numbers.')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Lessons' }).getByRole('button', { name: /A question/ })).toBeDisabled()
  await page.getByRole('button', { name: 'Finish lesson' }).click()
  await expect(page.getByText('1 of 3 lessons')).toBeVisible()

  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await page.getByLabel('3', { exact: true }).check()
  await page.getByRole('button', { name: 'Check answers' }).click()
  await expect(page.getByText('2 of 3 lessons')).toBeVisible()

  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await page.getByRole('button', { name: 'Check my work' }).click()
  await expect(page.getByText('Not passed yet')).toBeVisible({ timeout: 30_000 })
  await writeCode(page, 'module.exports = (x, y) => y + x')
  await page.getByRole('button', { name: 'Check my work' }).click()
  await expect(page.getByText('Course finished')).toBeVisible({ timeout: 30_000 })
  if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/player.png` })

  await page.getByRole('button', { name: 'All courses' }).click()
  await expect(page.getByRole('listitem', { name: 'Sums' }).getByText('Finished')).toBeVisible()
  // The project that the code ran in is not one of the person's own
  expect(await page.evaluate(async () => window.shopfloor.projects.list())).toEqual([])
})

test('a built-in course is copied, and only the copy is changed', async ({ page }) => {
  await page.getByRole('button', { name: 'Learn' }).click()
  const builtIn = page.getByRole('listitem', { name: 'Loops, Branches, and Tracks', exact: true })
  await expect(builtIn.getByRole('button', { name: 'Edit' })).toHaveCount(0)
  await builtIn.getByRole('button', { name: 'Copy' }).click()
  await expect(page.getByRole('button', { name: /Capstone quiz/ })).toBeVisible()
  if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/copy.png` })
  await page.getByLabel('Course title').fill('My loops')
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'All courses' }).click()
  await expect(page.getByRole('listitem', { name: 'My loops' })).toBeVisible()
  await expect(builtIn).toBeVisible()
  if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/list.png` })
})
