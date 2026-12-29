import { expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('a card starts as a task and moves with its run', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const file = path.join(projectDir, 'shopfloor.yaml')
    const steps = `    steps:
      - type: run-shell
        name: change
        command: echo changed > changed.txt
      - type: human-gate
        name: look
        prompt: Is it right?
`
    writeFileSync(file, readFileSync(file, 'utf8').replace(/ {4}steps:[\s\S]*?(?=environment)/, steps))
    await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/board`
    }, projectDir)
    const card = (column: string): ReturnType<typeof page.getByRole> =>
      page.getByRole('region', { name: column, exact: true }).getByRole('listitem', { name: 'Change a file' })

    await page.getByLabel('New task').fill('Change a file')
    await page.getByLabel('New task').press('Enter')
    await expect(card('Backlog')).toBeVisible()

    // An item that is attached to one task is sent to a new one
    await page.evaluate(async (dir) => {
      const project = (await window.shopfloor.projects.list()).find((p) => p.path === dir)
      const [task] = await window.shopfloor.tasks.list(project?.id ?? '')
      const from = { tool: 'Test', madeBy: 'you', at: new Date().toISOString() }
      await window.shopfloor.tasks.attachItem({
        projectId: project?.id ?? '',
        toTaskId: task.id,
        what: { name: 'Open door', item: { type: 'finding', value: { title: 'Open door', severity: 'low' } }, from }
      })
    }, projectDir)
    await page.reload()
    await card('Backlog').getByText('Change a file').click()
    await page.getByRole('button', { name: 'Send Open door to' }).click()
    await page.getByRole('menuitem', { name: 'Work board and backlog' }).click()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/send-to.png` })
    await page.getByRole('dialog', { name: 'Attach to a task' }).getByRole('button', { name: 'Attach' }).click()
    await expect(page.getByRole('listitem', { name: 'Open door' })).toBeVisible()

    // Dropping a card on Running asks how to start it.
    const target = await page.getByRole('region', { name: 'Running' }).boundingBox()
    await card('Backlog').getByText('Change a file').hover()
    await page.mouse.down()
    await page.mouse.move((target?.x ?? 0) + 60, (target?.y ?? 0) + 200, { steps: 8 })
    await page.mouse.up()
    // For 50 ms after a drop, dnd-kit swallows every click. Only a test is that fast.
    await page.waitForTimeout(100)
    await page.getByRole('dialog').getByRole('button', { name: 'Start' }).click()

    await expect(card('Needs you')).toBeVisible({ timeout: 20_000 })
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/board.png` })
    await card('Needs you').getByText('Change a file').click()
    await page.getByRole('button', { name: 'Approve' }).click()
    await page.getByRole('button', { name: 'All boards' }).click()
    await expect(card('In review')).toBeVisible({ timeout: 20_000 })

    await page.getByRole('button', { name: 'Actions for Change a file' }).click()
    await page.getByRole('menuitem', { name: 'Move to Done' }).click()
    await expect(card('Done')).toBeVisible()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/all-boards.png` })
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
