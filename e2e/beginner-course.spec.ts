import { expect, type Locator, type Page } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { test } from './fixtures/electron-app'

// Takes the course as a beginner would, doing what each lesson says. Only the lesson about AI needs one,
// and here it gets a stand-in.
test('somebody new finishes the course "Your first pipeline"', async ({ page, electronApp }) => {
  test.setTimeout(300_000)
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
    await expect(page.getByText(reason, { exact: false })).toBeVisible({ timeout: 2_000 })
  }
  const passes = async (said: string): Promise<void> => {
    await check()
    await expect(page.getByText('Passed', { exact: true })).toBeVisible({ timeout: 5_000 })
    await expect(page.getByText(said, { exact: false })).toBeVisible()
  }
  // A run is over a moment after its last step.
  const notYetSoon = (reason: string): Promise<void> => expect(() => notYet(reason)).toPass({ timeout: 30_000 })
  const passesSoon = (said: string): Promise<void> => expect(() => passes(said)).toPass({ timeout: 40_000 })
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

    const start = async (): Promise<void> => {
      await page.getByRole('button', { name: 'Run', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: /^Run / })
      await dialog.getByRole('textbox').fill('Greet and check')
      await dialog.getByRole('button', { name: 'Run', exact: true }).click()
    }
    const toPipelines = async (): Promise<void> => {
      await openProject()
      await openPage('Pipelines')
    }
    const box = (name: string, state = ''): Locator => page.getByRole('button', { name: new RegExp(`^${name}, .*${state}`, 'i') })
    const addStep = async (kind: string, name: string): Promise<void> => {
      await page.getByRole('button', { name: 'Add step' }).click()
      await page.getByRole('dialog').getByRole('button', { name: kind }).click()
      await page.getByLabel('Name', { exact: true }).fill(name)
      await expect(box(name)).toBeVisible()
    }
    const approve = (): Promise<void> => page.getByRole('button', { name: 'Approve', exact: true }).click({ timeout: 30_000 })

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
      await openProject()
      await openPage('Pipelines')
      await start()
      await expect(page.getByRole('button', { name: /^check, .*failed/i })).toBeVisible({ timeout: 30_000 })
      await shot('6-failed')
      await openCourse()
      await notYetSoon('Your last run failed')

      await openProject()
      await openPage('Pipelines')
      await command('check', 'git grep --no-index -i MORNING greeting.txt')
      await start()
      await expect(page.getByRole('button', { name: /^check, .*done/i })).toBeVisible({ timeout: 30_000 })
      await shot('6-done')
      await openCourse()
      await passesSoon('Well done')
      await next()
    })

    await test.step('repair a step that fails', async () => {
      await notYet('No run has failed at its first step yet')
      await toPipelines()
      await command('greet', 'ehco Good morning > greeting.txt')
      await start()
      await expect(box('greet', 'failed')).toBeVisible({ timeout: 30_000 })
      await page.getByRole('button', { name: 'Open run' }).click()
      await page.getByText('Show log').click()
      await expect(page.getByText(/ehco.*not (found|recognized)/).last()).toBeVisible()
      await shot('7-log')
      await openCourse()
      await notYetSoon('You have a failed run')
      await toPipelines()
      await command('greet', 'echo Good morning > greeting.txt')
      await start()
      await expect(box('check', 'done')).toBeVisible({ timeout: 30_000 })
      await openCourse()
      await passesSoon('and repaired it')
      await next()
    })

    await test.step('write a rule and let a run pass', async () => {
      await notYet('No step has a rule about failing yet')
      await toPipelines()
      await box('check').click()
      const rules = page.getByRole('region', { name: 'Rules' })
      const choose = async (field: string, option: string): Promise<void> => {
        await rules.getByRole('combobox', { name: field }).click()
        await page.getByRole('option', { name: option }).click()
      }
      await rules.getByRole('button', { name: 'Add rule' }).click()
      await rules.getByLabel('In your words').fill('The greeting must have my word in it')
      await rules.getByLabel('In your words').press('Tab')
      // The sentence sets the choices below it a moment later.
      await expect(rules.getByRole('combobox', { name: 'What is checked' })).toContainText('A person accepts')
      await choose('What is checked', 'The step finishes without failing')
      await choose('How strict', 'Overridable: I can let it pass')
      await rules.getByRole('button', { name: 'Save rule' }).click()
      await saved('tier: overridable')
      await command('greet', 'echo Good evening > greeting.txt')
      await start()
      await page.getByLabel('Why it may pass').fill('It is late')
      await shot('8-asks')
      await page.getByRole('button', { name: 'Let it pass', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Let it pass', exact: true })).toHaveCount(0)
      await openCourse()
      await passesSoon('because: It is late')
      await next()
    })

    await test.step('decide about a run', async () => {
      await notYet('There is no step for you')
      await toPipelines()
      await command('greet', 'echo Good morning friend > greeting.txt')
      await box('check').click()
      await addStep('Human', 'look')
      await page.locator('label', { hasText: /^Prompt/ }).getByRole('textbox').fill('Is this greeting friendly?')
      await saved('Is this greeting friendly?')
      await start()
      // The pipeline shows the question too, before the run gets there.
      await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeVisible({ timeout: 30_000 })
      await openCourse()
      await notYet('The run waits for you')
      await toPipelines()
      await page.getByRole('button', { name: 'Open run' }).click()
      await page.getByRole('button', { name: 'Open code' }).click()
      await page.getByText('greeting.txt', { exact: true }).first().click()
      await expect(page.locator('.monaco-editor').first()).toContainText('Good morning friend')
      await shot('9-look')
      await openPage('Pipelines')
      await approve()
      await openCourse()
      await passesSoon('You looked at the work')
      await next()
    })

    await test.step('let an AI do a step', async () => {
      await notYet('No step has an agent yet')
      await page.getByRole('button', { name: 'More' }).click()
      await page.getByRole('menuitem', { name: 'Settings' }).click()
      await expect(page.getByRole('heading', { name: 'Providers' })).toBeVisible()
      await openCourse()
      await toPipelines()
      await box('greet').click()
      await addStep('Agent', 'friend')
      await page.getByRole('combobox', { name: 'Model' }).click()
      await page.getByRole('option', { name: /tinyllama/ }).click()
      await page.locator('label', { hasText: /^Instructions/ }).getByRole('textbox').fill('Add one friendly line')
      await saved('Add one friendly line')
      await start()
      await approve()
      await openCourse()
      await passesSoon('An agent worked on your project')
      await next()
    })

    await test.step('make something of your own', async () => {
      await notYet('Your project has one pipeline')
      await toPipelines()
      await page.getByRole('button', { name: 'Add pipeline' }).click()
      for (const name of ['implement', 'verify']) {
        await box(name).click()
        await page.getByRole('button', { name: 'Remove step' }).click()
        const sure = page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true })
        if (await sure.isVisible()) await sure.click()
        await expect(box(name)).toHaveCount(0)
      }
      await shot('11-empty')
      const lines = ['echo How to make tea > guide.txt', 'echo Boil the water >> guide.txt', 'echo Pour it on the leaves >> guide.txt', 'git grep --no-index -i water guide.txt']
      for (const [i, line] of lines.entries()) {
        await addStep('Command', `part${i + 1}`)
        await commandField.fill(line)
        await saved(line)
      }
      await addStep('Human', 'decide')
      await saved('name: decide')
      await shot('11-built')
      await openCourse()
      await notYet('Now start a run of it')
      await toPipelines()
      await page.getByRole('tab').last().click()
      await start()
      await approve()
      await openCourse()
      await notYetSoon('Your guide is ready, but still only on its branch')
      await openProject()
      await openPage('Board')
      await page.getByRole('region', { name: 'In review', exact: true }).getByRole('listitem').first().getByText('Greet and check').click()
      await page.getByRole('button', { name: 'Add to project' }).click()
      await expect(page.getByText('Your project has this run\u2019s work.')).toBeVisible()
      await shot('11-added')
      expect(readFileSync(join(documents, 'Shopfloor', 'practice', 'guide.txt'), 'utf8')).toContain('Boil the water')
      await openCourse()
      await passes('You planned it, built it, checked it')
      await expect(page.getByText('Course finished')).toBeVisible()
      await shot('11-finished')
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
