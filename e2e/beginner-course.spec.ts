import { expect, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { test } from './fixtures/electron'

// Takes the course as a beginner would, doing what each lesson says. No AI, no account.
test('somebody new finishes the course "Your first pipeline"', async ({ page, electronApp }) => {
  test.setTimeout(180_000)
  page.setDefaultTimeout(10_000)
  const documents = mkdtempSync(join(tmpdir(), 'shopfloor-documents-'))
  const shot = async (name: string): Promise<void> => {
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/course-${name}.png` })
  }
  const openCourse = async (): Promise<void> => {
    await page.getByRole('button', { name: 'Learn' }).click()
    await page.getByRole('listitem', { name: 'Your first pipeline' }).getByRole('button').first().click()
  }
  const openProject = (): Promise<void> => page.getByRole('button', { name: 'Open the project' }).click()
  const openPage = (name: string): Promise<void> => page.getByTestId('project-bar').getByRole('button', { name }).click()
  const check = (): Promise<void> => page.getByRole('button', { name: 'Check my work' }).click()
  const notYet = async (reason: string): Promise<void> => {
    await check()
    await expect(page.getByText('Not passed yet')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(reason, { exact: false })).toBeVisible()
  }
  const passes = async (said: string): Promise<void> => {
    await check()
    await expect(page.getByText(said, { exact: false })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText('Lesson finished')).toBeVisible()
  }
  const next = (): Promise<void> => page.getByRole('button', { name: 'Next', exact: true }).click()

  try {
    await electronApp.evaluate(({ app }, dir) => app.setPath('documents', dir), documents)

    await test.step('what Shopfloor is for', async () => {
      await page.getByRole('button', { name: 'Learn' }).click()
      await expect(page.getByRole('listitem').first()).toContainText('Your first pipeline')
      await openCourse()
      await answer(page, ['A task', 'Two', 'An AI agent, a command or a person'])
      await shot('1')
      await next()
    })

    await test.step('make a practice project and change a file', async () => {
      await page.getByRole('button', { name: 'Make a practice project' }).click()
      await notYet('The three dots are still in about-me.txt')
      await shot('2')
      await openProject()
      await openPage('Code')
      await page.getByText('about-me.txt', { exact: true }).click()
      await page.locator('.monaco-editor').first().click()
      await page.keyboard.press('ControlOrMeta+A')
      await page.keyboard.type('My name is Robin')
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      await openCourse()
      await passes('My name is Robin')
      await next()
    })

    const commandField = page.locator('label', { hasText: /^Command/ }).getByRole('textbox')
    const command = async (step: string, text: string): Promise<void> => {
      await page.getByRole('button', { name: new RegExp(`^${step}, `) }).click()
      await commandField.fill(text)
      await saved(text)
    }
    // It saves by itself, but a test is faster than that.
    const saved = (text: string): Promise<void> =>
      expect.poll(() => readFileSync(join(documents, 'Shopfloor', 'practice', 'shopfloor.yaml'), 'utf8')).toContain(text)

    await test.step('change what a step does', async () => {
      await notYet('The command still says "Hello from Shopfloor"')
      await openProject()
      await openPage('Pipelines')
      await command('greet', 'echo Good morning > greeting.txt')
      await openCourse()
      await passes('Good morning')
      await next()
    })

    await test.step('start a run', async () => {
      await notYet('There is no run yet')
      await openProject()
      await page.getByTestId('task-title-input').fill('Say hello')
      await page.getByTestId('task-description-input').fill('Greet the reader')
      await page.getByRole('button', { name: 'Submit task' }).click()
      await page.getByRole('button', { name: 'Return to workspace' }).click({ timeout: 30_000 })
      await shot('4')
      await openCourse()
      await passes('In it is: Good morning')
      await next()
    })

    await test.step('see what the run made', async () => {
      await openCourse()
      await answer(page, ['greeting.txt', 'No, only in the copy of the run', 'Nothing', 'On a branch, which is a separate version of the project'])
      await next()
    })

    await test.step('let the pipeline check itself', async () => {
      await notYet('Your pipeline has one step')
      await openProject()
      await openPage('Pipelines')
      await page.getByRole('button', { name: /^greet, / }).click()
      await page.getByRole('button', { name: 'Add step' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Command' }).click()
      await page.getByLabel('Name', { exact: true }).fill('check')
      await commandField.fill('git grep --no-index -i Hello greeting.txt')
      await saved('-i Hello')
      await openCourse()
      await notYet('Now start a new run')
      const start = async (): Promise<void> => {
        await page.getByRole('button', { name: 'Run', exact: true }).click()
        const dialog = page.getByRole('dialog', { name: 'Run default' })
        await dialog.getByRole('textbox').fill('Greet and check')
        await dialog.getByRole('button', { name: 'Run', exact: true }).click()
      }
      await openProject()
      await openPage('Pipelines')
      await start()
      await expect(page.getByRole('button', { name: /^check, .*failed/i })).toBeVisible({ timeout: 30_000 })
      await shot('6-failed')
      await openCourse()
      // The run is over a moment after its last step.
      await expect(async () => notYet('Your last run failed')).toPass({ timeout: 30_000 })

      await openProject()
      await openPage('Pipelines')
      await command('check', 'git grep --no-index -i MORNING greeting.txt')
      await start()
      await expect(page.getByRole('button', { name: /^check, .*done/i })).toBeVisible({ timeout: 30_000 })
      await shot('6-done')
      await openCourse()
      await expect(async () => {
        await check()
        await expect(page.getByText('Course finished')).toBeVisible({ timeout: 5_000 })
      }).toPass({ timeout: 30_000 })
      await expect(page.getByText('Course finished')).toBeVisible({ timeout: 30_000 })
      await shot('6-finished')
    })
  } catch (err) {
    await shot('error')
    throw err
  } finally {
    await electronApp.close()
    rmSync(documents, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
})

async function answer(page: Page, answers: string[]): Promise<void> {
  const questions = page.getByRole('group')
  for (const [i, text] of answers.entries()) await questions.nth(i).getByLabel(text, { exact: true }).check()
  await page.getByRole('button', { name: 'Check answers' }).click()
  await expect(page.getByText('Lesson finished')).toBeVisible()
}
