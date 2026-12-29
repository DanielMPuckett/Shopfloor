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

    // Dropping a card on Running asks how to start it.
    const target = await page.getByRole('region', { name: 'Running' }).boundingBox()
    await card('Backlog').getByText('Change a file').hover()
    await page.mouse.down()
    await page.mouse.move((target?.x ?? 0) + 60, (target?.y ?? 0) + 200, { steps: 8 })
    await page.mouse.up()
    // After a drop, dnd-kit stops every click for 50 ms.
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
