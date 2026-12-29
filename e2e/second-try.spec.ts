import { expect } from '@playwright/test'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { test } from './fixtures/electron-app'
import { createTempProject } from './fixtures/temp-project'

test('a low grade leads to a better skill, and that to a better second try', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const yaml = path.join(projectDir, 'shopfloor.yaml')
    const loop = 'improvement_loop:\n  dimensions:\n    - name: manners\n      trigger_rewrite_below: C\n      on_trigger: [rewrite_skill, retry_task]\n  triggers:\n    manual: true\n'
    const before = readFileSync(yaml, 'utf8')
    writeFileSync(yaml, `${before.replace(/^improvement_loop:\n(?: .*\n?)*/m, '')}\n${loop}`)
    const id = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/tasks`
      return project.id
    }, projectDir)
    const go = (where: string): Promise<string> => page.evaluate((hash) => (window.location.hash = hash), `#/projects/${id}/${where}`)

    await page.getByTestId('task-title-input').fill('Greet')
    await page.getByTestId('task-description-input').fill('Write a greeting')
    await page.getByTestId('task-description-input').press('Control+Enter')
    await expect(page.getByRole('button', { name: 'Run again' })).toBeVisible({ timeout: 30000 })

    await go('settings')
    await page.getByRole('button', { name: 'Run improvement now' }).click()
    await expect(page.getByText('The greeting is short.')).toBeVisible()
    await page.getByRole('button', { name: 'Grade history' }).click()
    const skill = page.getByRole('region', { name: 'Better skills' })
    await expect(skill).toContainText('Write hello, friend.')
    const file = path.join(projectDir, '.claude', 'skills', 'manners', 'SKILL.md')
    expect(existsSync(file)).toBe(false)
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/better-skill.png` })
    await skill.getByRole('button', { name: 'Accept and try again' }).click()
    await expect(page.getByText('Trying the task again')).toBeVisible()
    expect(readFileSync(file, 'utf8')).toBe('Write hello, friend.')

    // The second try is graded by itself, and is better.
    await expect
      .poll(() => page.evaluate(async (dir) => (await window.shopfloor.grading.getHistory(dir))[0].points.map((p) => p.grade), projectDir), { timeout: 30000 })
      .toEqual(['D', 'A'])
    await go('tasks')
    await page.getByRole('option', { name: /Greet/ }).click()
    await expect(page.getByText('Started by a low grade on the try before.')).toBeVisible()
    await go('improvement')
    await expect(page.getByLabel('Grade trend, most recent: A')).toBeVisible()
    await expect(skill).toHaveCount(0)
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
