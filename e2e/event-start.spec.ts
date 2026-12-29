import { expect } from '@playwright/test'
import { execFileSync } from 'child_process'
import { readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('a changed file, a commit and a finished run each start a pipeline', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const file = path.join(projectDir, 'shopfloor.yaml')
    const pipeline = (name: string, command: string): string =>
      `  ${name}:\n    steps:\n      - { type: run-shell, name: only, command: ${command} }\n`
    writeFileSync(
      file,
      `version: 1
project: { name: test-project, output: { mode: local } }
pipelines:
${pipeline('check', 'git show HEAD:notes.md')}${pipeline('release', 'echo released')}${pipeline('report', 'echo reported')}`
    )
    writeFileSync(path.join(projectDir, '.gitignore'), '.shopfloor/\n')
    const id = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      return project.id
    }, projectDir)
    const open = (hash: string): Promise<string> => page.evaluate((h) => (window.location.hash = h), hash)
    const tasks = (): Promise<string[]> =>
      page.evaluate(async (p) => (await window.shopfloor.tasks.list(p)).map((t) => t.title).sort(), id)

    const row = page.getByTestId(/^entry-point-/)
    const startOn = async (name: string, choose: () => Promise<unknown>): Promise<void> => {
      await open(`#/projects/${id}/pipeline?pipeline=${name}`)
      await expect(page.getByRole('tab', { name, exact: true }).or(page.getByText(name, { exact: true })).first()).toBeVisible()
      await row.getByRole('button', { name: 'Edit' }).click()
      await row.getByLabel('Started by').selectOption('event')
      await choose()
      await row.getByRole('button', { name: 'Done' }).click()
      await row.getByRole('button', { name: 'Turn on' }).click()
      await expect(row.getByRole('button', { name: 'Pause' })).toBeVisible()
      await open('#/hub')
      await expect(row).toHaveCount(0)
    }
    await startOn('check', async () => {
      await row.getByRole('combobox', { name: /^Event/ }).selectOption('file')
      await row.getByLabel('Files').fill('*.md')
      await row.getByLabel('Files').blur()
    })
    await startOn('release', () => row.getByRole('combobox', { name: /^Event/ }).selectOption('commit'))
    await startOn('report', async () => {
      await row.getByRole('combobox', { name: /^Event/ }).selectOption('run')
      await row.getByLabel('Of pipeline').selectOption('check')
      await row.getByLabel('When it').selectOption('success')
    })
    await expect.poll(() => readFileSync(file, 'utf8')).toMatch(/event: run\n\s+pipeline: check\n\s+result: success/)

    // Long enough for the app to have seen that they are on.
    await page.waitForTimeout(7000)
    for (let i = 0; i < 5; i++) writeFileSync(path.join(projectDir, 'notes.md'), `note ${i}\n`)
    // The step reads the note, which was never committed. Its success starts the report.
    await expect.poll(tasks, { timeout: 40000 }).toEqual(['check', 'report'])

    execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'Version 2'], { cwd: projectDir })
    await expect.poll(tasks, { timeout: 20000 }).toEqual(['check', 'release', 'report'])
    // Nothing starts anything else.
    await page.waitForTimeout(10000)
    expect(await tasks()).toEqual(['check', 'release', 'report'])

    await open(`#/projects/${id}/tasks`)
    for (const [task, by] of [
      ['check', /^Started by a change to notes\.md/],
      ['release', /^Started by a new commit, \w+ Version 2/],
      ['report', /^Started by the pipeline check, which finished: check/]
    ] as const) {
      await page.getByRole('option', { name: new RegExp(`^${task}`) }).first().click()
      await expect(page.getByTestId('run-started-by')).toHaveText(by)
    }
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
