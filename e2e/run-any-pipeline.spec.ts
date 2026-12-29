import { expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('any pipeline can be run, and the run says which', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const file = path.join(projectDir, 'shopfloor.yaml')
    const step = (name: string, command: string): string =>
      `  ${name}:\n    steps:\n      - type: run-shell\n        name: only\n        command: ${command}\n`
    // A half-built pipeline in the same file must not stop the others.
    const unfinished = '  half:\n    steps:\n      - type: invoke-model\n        name: later\n        model: ""\n'
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace('environment: {}', `${step('docs', 'echo docs')}${unfinished}environment: {}`)
    )

    const id = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      return project.id
    }, projectDir)
    const open = (hash: string): Promise<string> => page.evaluate((h) => (window.location.hash = h), hash)
    const runButton = page.getByRole('button', { name: 'Run', exact: true })
    const ended = page.getByRole('button', { name: 'Run again' })
    // The task form on the left has one, too.
    const choice = page.getByRole('combobox', { name: 'Pipeline' }).last()

    await open(`#/projects/${id}/pipeline`)
    await page.getByRole('tab', { name: 'half' }).or(page.getByText('half', { exact: true })).first().click()
    await runButton.click()
    await expect(page.getByText('later: Choose a model')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await page.getByText('docs', { exact: true }).click()
    await runButton.click()
    await page.getByLabel('What should it do?').fill('Update the docs')
    await page.getByRole('dialog').getByRole('button', { name: 'Run', exact: true }).click()
    await page.getByRole('region', { name: 'Run' }).getByRole('button', { name: 'Open run' }).click()
    await expect(page.getByTestId('run-pipeline')).toHaveText('docs pipeline')

    // The same pipeline is offered again, and another can be picked.
    await expect(ended).toBeVisible({ timeout: 20000 })
    await expect(choice).toHaveText('docs pipeline')
    await choice.click()
    await page.getByRole('option', { name: 'default pipeline' }).click()
    await ended.click()
    await expect(page.getByTestId('run-pipeline')).toHaveText('default pipeline')
    await expect(ended).toBeVisible({ timeout: 20000 })

    // The task form remembers its last choice.
    const formChoice = page.locator('form').getByRole('combobox', { name: 'Pipeline' })
    await formChoice.click()
    await page.getByRole('option', { name: 'docs pipeline' }).click()
    await page.getByTestId('task-title-input').fill('More docs')
    await page.getByTestId('task-description-input').fill('Write more')
    await page.getByTestId('task-description-input').press('Control+Enter')
    await expect(page.getByTestId('run-pipeline')).toHaveText('docs pipeline')
    await open('#/hub')
    await expect(page.getByTestId('task-title-input')).toHaveCount(0)
    await open(`#/projects/${id}/tasks`)
    await expect(formChoice).toHaveText('docs pipeline')
    await expect(page.getByRole('option', { name: /More docs/ })).toContainText('docs pipeline')
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
