import { expect, type Page } from '@playwright/test'
import { execSync } from 'child_process'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import path from 'path'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

/** Registers a project whose pipeline is this one command, submits a task and opens it. */
async function submitTask(page: Page, projectDir: string, command: string): Promise<void> {
  writeFileSync(
    path.join(projectDir, 'shopfloor.yaml'),
    `version: 1
project:
  name: test-project
  output:
    mode: branch
pipelines:
  default:
    steps:
      - type: run-shell
        name: work
        command: ${JSON.stringify(command)}
`
  )
  const { projectId, taskId } = await page.evaluate(
    async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      const task = await window.shopfloor.tasks.create(project.id, { title: 'My task', description: '' })
      await window.shopfloor.runs.submit(task.id, 'default')
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      return { projectId: project.id, taskId: task.id }
    },
    projectDir
  )
  await page.evaluate((hash) => (window.location.hash = hash), `#/projects/${projectId}/tasks?taskId=${taskId}`)
}

test('stopping a run keeps its work', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    await submitTask(page, projectDir, `echo hello> hello.txt && node -e "setInterval(() => {}, 1000)"`)
    await expect
      .poll(() => readdirSync(projectDir, { recursive: true }).some((file) => /worktrees.*hello\.txt$/.test(String(file))))
      .toBe(true)
    await page.getByTestId('stop-run').click()

    await expect(page.getByTestId('run-error')).toContainText('You stopped this run.')
    await expect(page.getByTestId('stop-run')).toHaveCount(0)
    const branch = execSync('git branch --list "shopfloor/*" --format="%(refname:short)"', { cwd: projectDir, encoding: 'utf8' }).trim()
    expect(execSync(`git show ${branch}:hello.txt`, { cwd: projectDir, encoding: 'utf8' })).toContain('hello')
    await expect(page.getByRole('option', { name: /Stopped/ })).toBeVisible()
    // Also when the page is opened again, instead of following the run as it goes.
    await page.reload()
    await expect(page.getByRole('option', { name: /Stopped/ })).toBeVisible()
    await page.getByRole('option', { name: /Stopped/ }).click()

    await page.getByTestId('delete-work').click()
    await page.getByTestId('confirm-delete-work').click()
    await expect(page.getByTestId('run-branch')).toHaveCount(0)
    expect(execSync('git branch --list "shopfloor/*"', { cwd: projectDir, encoding: 'utf8' })).toBe('')
  } finally {
    // Close the app first: Windows can't delete the project's open database.
    await electronApp.close()
    await cleanup()
  }
})

test('a run that changed nothing says so', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    await submitTask(page, projectDir, 'echo hello')
    await expect(page.getByTestId('run-no-changes')).toBeVisible()
    // The run's copy and branch are removed right after the run ends, which takes a moment on Windows.
    await expect
      .poll(() => execSync('git branch -a', { cwd: projectDir, encoding: 'utf8' }))
      .not.toContain('shopfloor/')
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('the work of a finished run can be added to the project', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  const file = path.join(projectDir, 'hello.txt')
  try {
    await submitTask(page, projectDir, 'echo hello> hello.txt')
    const add = page.getByRole('button', { name: 'Add to project' })
    writeFileSync(file, 'mine')
    await add.click()
    await expect(page.getByText('You changed hello.txt too, and have not committed that yet.', { exact: false })).toBeVisible()
    expect(readFileSync(file, 'utf8')).toBe('mine')

    rmSync(file)
    await add.click()
    await expect(page.getByTestId('run-branch')).toContainText('Your project has this run\u2019s work.')
    await expect(add).toHaveCount(0)
    expect(readFileSync(file, 'utf8')).toContain('hello')
    await page.getByTestId('project-bar').getByRole('button', { name: 'Board' }).click()
    await expect(page.getByRole('region', { name: 'Done', exact: true }).getByRole('listitem', { name: 'My task' })).toBeVisible()
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
