import { expect } from '@playwright/test'
import { execFileSync } from 'child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'fs'
import path from 'path'
import { parse } from 'yaml'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

const PASSWORD = 'correct horse battery'
const VALUE = 'sk-live-0123456789'

test('a person keeps a secret, and a pipeline uses it without showing it', async ({ page, electronApp }) => {
  test.setTimeout(120_000)
  const { projectDir, cleanup } = await createTempProject()
  const shot = async (name: string): Promise<void> => {
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/vault-${name}.png` })
  }
  const yaml = path.join(projectDir, 'shopfloor.yaml')
  try {
    writeFileSync(path.join(projectDir, 'deploy.js'), `console.log('used', process.env.DEPLOY_KEY, process.env.DEPLOY_KEY.length)`)
    writeFileSync(yaml, 'version: 1\nproject:\n  name: shop\n  output:\n    mode: local\npipelines:\n  default:\n    steps:\n      - type: run-shell\n        name: deploy\n        command: node deploy.js\n')
    execFileSync('git', ['add', '-A'], { cwd: projectDir })
    execFileSync('git', ['commit', '-qm', 'deploy'], { cwd: projectDir })
    const projectId = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/tools/password-and-secrets-vault`
      return project.id
    }, projectDir)

    await page.getByLabel('New password', { exact: true }).fill(PASSWORD)
    await page.getByLabel('The same password again').fill('something else')
    await page.getByRole('button', { name: 'Make the vault' }).click()
    await expect(page.getByRole('alert')).toContainText('not the same')
    await shot('make')
    await page.getByLabel('The same password again').fill(PASSWORD)
    await page.getByRole('button', { name: 'Make the vault' }).click()

    await page.getByRole('button', { name: 'New secret' }).click()
    await page.getByLabel('Name', { exact: true }).fill('deploy-key')
    await page.getByLabel('Key', { exact: true }).fill(VALUE)
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('heading', { name: 'deploy-key' })).toBeVisible()
    await page.getByRole('button', { name: 'New secret' }).click()
    await page.getByLabel('Kind').selectOption('login')
    await page.getByLabel('Name', { exact: true }).fill('database')
    await page.getByLabel('User name').fill('ada')
    await page.getByRole('button', { name: 'Make one' }).click()
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue(/^\S{24}$/)
    await shot('login')
    await page.getByRole('button', { name: 'Save' }).click()

    await expect(page.getByRole('heading', { name: 'database' })).toBeVisible()

    // Hidden until asked for, and copied without being shown
    const list = page.getByRole('list', { name: 'Secrets' })
    await page.getByLabel('Find a secret').fill('ada')
    await expect(list.getByRole('button')).toHaveCount(1)
    await page.getByLabel('Find a secret').fill('')
    await list.getByRole('button', { name: /deploy-key/ }).click()
    await expect(page.getByText(VALUE)).toBeHidden()
    await page.getByRole('button', { name: 'Copy Key' }).click()
    await expect(page.getByText('taken off the clipboard after 30 seconds')).toBeVisible()
    await expect.poll(() => electronApp.evaluate(({ clipboard }) => clipboard.readText())).toBe(VALUE)
    await expect(page.getByText(VALUE)).toBeHidden()
    await page.getByRole('button', { name: 'Show Key' }).click()
    await expect(page.getByText(VALUE)).toBeVisible()
    await page.getByRole('button', { name: 'Hide Key' }).click()
    await expect(page.getByText(VALUE)).toBeHidden()
    await expect(page.getByRole('region', { name: 'Used in' })).toContainText('No pipeline names it')

    // A weak password is told apart, and can be let be
    await page.getByRole('button', { name: 'New secret' }).click()
    await page.getByLabel('Name', { exact: true }).fill('old-forum')
    await page.getByLabel('Kind').selectOption('login')
    await page.getByLabel('Password', { exact: true }).fill('password1')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('heading', { name: 'old-forum' })).toBeVisible()
    await page.getByRole('button', { name: 'Warnings 1' }).click()
    await expect(page.getByRole('list', { name: 'Warnings' })).toContainText('less than a second')
    await shot('warnings')
    await page.getByRole('button', { name: 'Dismiss: old-forum Weak' }).click()
    await expect(page.getByText('Nothing to warn about')).toBeVisible()
    await page.getByText('Dismissed (1)').click()
    await page.getByRole('list', { name: 'Dismissed' }).getByRole('button', { name: 'old-forum', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'old-forum' })).toBeVisible()

    // From another password manager, and out again. The test answers the system's own dialogs.
    const file = path.join(projectDir, 'from-browser.csv')
    const out = path.join(projectDir, 'out.csv')
    writeFileSync(file, `name,url,username,password\nOld forum,,,password1\nBank,https://bank.com,ada,${VALUE}2\n`)
    await electronApp.evaluate(({ dialog }, [open, save]) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [open] })
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: save })
    }, [file, out])
    await page.getByRole('button', { name: 'Import…' }).click()
    const inFile = page.getByRole('list', { name: 'Secrets in the file' })
    await expect(inFile.getByText('Same as old-forum in the vault')).toBeVisible()
    await expect(inFile.getByLabel('Add Old-forum')).not.toBeChecked()
    await shot('import')
    await page.getByRole('button', { name: 'Add 1 secret' }).click()
    await expect(page.getByRole('heading', { name: '1 secret added' })).toBeVisible()
    await shot('imported')
    await page.getByRole('button', { name: 'Delete the file' }).click()
    await expect(page.getByRole('button', { name: 'Delete the file' })).toBeHidden()
    expect(existsSync(file)).toBe(false)
    await page.getByRole('button', { name: 'Export…', exact: true }).click()
    await shot('export')
    await page.getByLabel(/as a table/).check()
    await expect(page.getByRole('alert')).toContainText('Anyone who gets this file can read every password')
    await page.getByLabel('Password of the vault').fill(PASSWORD)
    await shot('export-readable')
    await page.getByRole('button', { name: 'Export readable…' }).click()
    await expect(page.getByText('Exported', { exact: true })).toBeVisible()
    expect(readFileSync(out, 'utf8')).toContain(`"Bank","https://bank.com","ada","${VALUE}2",""`)
    rmSync(out)

    // A step names it
    await page.evaluate((id) => (window.location.hash = `#/projects/${id}/pipeline`), projectId)
    await page.getByRole('button', { name: /^deploy, / }).click()
    await page.getByRole('button', { name: 'Add secret' }).click()
    await page.getByLabel('Variable').fill('DEPLOY_KEY')
    await page.getByLabel('Name of the secret').fill('deploy-kez')
    await expect(page.getByText('The vault doesn’t have it')).toBeVisible()
    await page.getByLabel('Name of the secret').fill('deploy-key')
    await expect(page.getByText('The vault doesn’t have it')).toBeHidden()
    await shot('step')
    await expect.poll(() => JSON.stringify(parse(readFileSync(yaml, 'utf8')).pipelines.default)).toContain('"secrets":{"DEPLOY_KEY":"deploy-key"}')

    await page.evaluate((id) => (window.location.hash = `#/projects/${id}/tools/password-and-secrets-vault`), projectId)
    await page.getByRole('list', { name: 'Secrets' }).getByRole('button', { name: /deploy-key/ }).click()
    await expect(page.getByRole('region', { name: 'Used in' })).toContainText('default, step “deploy”')
    await shot('secret')
    await page.getByRole('button', { name: 'Lock', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'The vault is locked' })).toBeVisible()
    await expect(page.getByText('deploy-key')).toBeHidden()

    // The run waits for the vault, and then for a yes
    const runId = await page.evaluate(async (id) => {
      const task = await window.shopfloor.tasks.create(id, { title: 'Deploy it', description: '' })
      const { runId } = await window.shopfloor.runs.submit(task.id, 'default')
      window.location.hash = '#/'
      return runId
    }, projectId)
    await expect(page.getByText('needs deploy-key from the vault')).toBeVisible({ timeout: 20_000 })
    await shot('waiting')
    await page.getByLabel('Password of the vault').fill('wrong password')
    await page.getByRole('button', { name: 'Unlock' }).click()
    await expect(page.getByText('This is not the password of the vault')).toBeVisible()
    await page.getByLabel('Password of the vault').fill(PASSWORD)
    await page.getByRole('button', { name: 'Unlock' }).click()
    await expect(page.getByText('for the first time')).toBeVisible({ timeout: 20_000 })
    await shot('first-use')
    await page.getByRole('button', { name: 'Allow', exact: true }).click()
    const messages = (): Promise<string> => page.evaluate(async ({ id, dir }) => JSON.stringify(await window.shopfloor.runs.getMessages(id, dir)), { id: runId, dir: projectDir })
    await expect.poll(messages, { timeout: 20_000 }).toContain('used [secret: deploy-key]')
    expect(await messages()).not.toContain(VALUE)
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('a beginner uses a practice secret in a pipeline, from Learn', async ({ page, electronApp }) => {
  test.setTimeout(120_000)
  const { projectDir, cleanup } = await createTempProject()
  const shot = async (name: string): Promise<void> => {
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/vault-lesson-${name}.png` })
  }
  const pipelines = (): string[] => Object.keys(parse(readFileSync(path.join(projectDir, 'shopfloor.yaml'), 'utf8')).pipelines)
  try {
    await page.evaluate(async (dir) => {
      await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = '#/learn'
    }, projectDir)
    await page.getByRole('listitem', { name: 'Use a secret without showing it' }).getByRole('button').click()
    const lesson = page.getByRole('complementary', { name: 'Lesson' })
    const next = lesson.getByRole('button', { name: 'Next' })
    const did = (): Promise<void> => expect(lesson.getByText('You did it')).toBeVisible({ timeout: 30_000 })
    await page.getByLabel('New password', { exact: true }).fill(PASSWORD)
    await page.getByLabel('The same password again').fill(PASSWORD)
    await page.getByRole('button', { name: 'Make the vault' }).click()
    await next.click()

    await expect(next).toBeDisabled()
    await page.getByRole('button', { name: 'New secret' }).click()
    await page.getByLabel('Name', { exact: true }).fill('practice-key')
    await page.getByLabel('Key', { exact: true }).fill('blue giraffe 42')
    await page.getByRole('button', { name: 'Save' }).click()
    await did()
    await shot('stored')
    await next.click()
    await next.click()

    await lesson.getByRole('button', { name: 'Open Pipelines' }).click()
    await expect(next).toBeDisabled()
    await lesson.getByRole('button', { name: 'Make the practice pipeline' }).click()
    await did()
    await next.click()
    await page.getByRole('button', { name: /^print-key, / }).click()
    await page.getByRole('button', { name: 'Add secret' }).click()
    await page.getByLabel('Variable').fill('PRACTICE_KEY')
    await page.getByLabel('Name of the secret').fill('practice-key')
    await did()
    await shot('step')
    await next.click()
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await page.getByLabel('What should it do?').fill('Practice')
    await page.getByRole('dialog').getByRole('button', { name: 'Run', exact: true }).click()
    await page.getByRole('button', { name: 'Allow', exact: true }).click({ timeout: 30_000 })
    await did()
    await next.click()
    await expect(page.getByRole('log', { name: 'Output' })).toContainText('The key is [secret: practice-key]')
    await expect(page.getByText('giraffe')).toBeHidden()
    await shot('output')
    await next.click()
    await page.getByRole('button', { name: 'Delete pipeline practice' }).click()
    await did()
    await expect.poll(pipelines).toEqual(['default'])
    await next.click()
    await lesson.getByRole('button', { name: /^Open Password/ }).click()
    await expect(page.getByRole('list', { name: 'Secrets' })).toBeVisible()
    await lesson.getByRole('button', { name: 'Finish' }).click()
    await expect(lesson.getByText('You finished this lesson.')).toBeVisible()
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
