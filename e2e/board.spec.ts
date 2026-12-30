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

test('a person changes the stages and fields of a board', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      await window.shopfloor.tasks.create(project.id, { title: 'Fix the door', description: '' })
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/board`
    }, projectDir)
    const stages = (): Promise<string[]> => page.getByRole('region').getByRole('heading', { level: 2 }).allTextContents()
    await page.getByRole('button', { name: 'Change board' }).click()
    const dialog = page.getByRole('dialog', { name: 'Change the board' })
    await dialog.getByLabel('New stage').fill('Ready')
    await dialog.getByLabel('New stage').press('Enter')
    for (let i = 0; i < 4; i++) {
      await expect(dialog.getByLabel(/^Name of the stage/)).toHaveCount(6)
      await dialog.getByRole('button', { name: 'Move Ready left' }).click()
      await expect(dialog.getByLabel(/^Name of the stage/).nth(4 - i)).toHaveValue('Ready')
    }
    await dialog.getByLabel('New field', { exact: true }).fill('Area')
    await dialog.getByLabel('What the new field holds').selectOption('labels')
    await dialog.getByLabel('List of the new field, with commas').fill('Kitchen, Garden')
    await dialog.getByRole('button', { name: 'Add field' }).click()
    await expect(dialog.getByRole('listitem', { name: 'Area' })).toBeVisible()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/board-settings.png` })
    await page.keyboard.press('Escape')

    // One task goes through the new stage, and moves on when that is removed
    await page.getByRole('button', { name: 'Actions for Fix the door' }).click()
    await page.getByRole('menuitem', { name: 'Move to Ready' }).click()
    const ready = page.getByRole('region', { name: 'Ready', exact: true })
    await ready.getByText('Fix the door').click()
    await page.getByLabel('Type', { exact: true }).selectOption('Bug')
    await page.getByLabel('Garden').check()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/board-task.png` })
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
    await expect(ready.getByText('Bug · Garden')).toBeVisible()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/board-stages.png` })
    await page.getByRole('button', { name: 'Change board' }).click()
    await dialog.getByRole('button', { name: 'Remove Ready' }).click()
    const question = page.getByRole('dialog', { name: 'Remove Ready?' })
    await expect(question).toContainText('1 task will move.')
    await question.getByRole('button', { name: 'Remove stage' }).click()
    await expect(question).toBeHidden()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('region', { name: 'Backlog', exact: true }).getByText('Fix the door')).toBeVisible()
    expect((await stages()).map((s) => s.replace(/\d+$/, ''))).toEqual(['Backlog', 'Running', 'Needs you', 'In review', 'Done'])
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('a person puts tasks in order, and plans and finishes a sprint', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      for (const title of ['Paint', 'Saw', 'Measure']) await window.shopfloor.tasks.create(project.id, { title, description: '' })
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/board`
    }, projectDir)
    const shoot = async (name: string): Promise<void> => {
      if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
    }
    await page.getByRole('button', { name: 'Plan', exact: true }).click()
    const backlog = page.getByRole('region', { name: 'Backlog', exact: true })
    await expect(backlog.getByRole('listitem')).toHaveText([/Measure/, /Saw/, /Paint/])
    const newSprint = async (goal: string): Promise<void> => {
      await page.getByRole('button', { name: 'New sprint' }).click()
      const dialog = page.getByRole('dialog', { name: 'New sprint' })
      await dialog.getByLabel('Goal').fill(goal)
      await dialog.getByLabel('First day').fill('2026-12-01')
      await dialog.getByRole('button', { name: 'Add sprint' }).click()
      await expect(dialog).toBeHidden()
    }
    await newSprint('A table that stands')
    await newSprint('')

    // With the pointer: into the sprint, then before another one
    const drag = async (from: string, to: import('@playwright/test').Locator): Promise<void> => {
      await page.getByRole('listitem', { name: from }).hover()
      await page.mouse.down()
      const box = await to.boundingBox()
      if (box == null) throw new Error('Nowhere to drop it')
      await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 8 })
      await page.mouse.up()
      await page.waitForTimeout(100)
    }
    const one = page.getByRole('region', { name: 'Sprint 1', exact: true })
    await drag('Measure', one.getByText('No tasks'))
    await expect(one.getByRole('listitem')).toHaveText([/Measure/])
    await drag('Paint', one.getByRole('listitem', { name: 'Measure' }))
    await expect(one.getByRole('listitem')).toHaveText([/Paint/, /Measure/])
    // And from the menu, as on the keyboard
    await page.getByRole('button', { name: 'Actions for Paint' }).click()
    await page.getByRole('menuitem', { name: 'Move down' }).click()
    await expect(one.getByRole('listitem')).toHaveText([/Measure/, /Paint/])
    await one.getByRole('button', { name: 'Start sprint' }).click()
    await expect(one).toContainText('Going on')
    await shoot('plan')

    // The board can show the sprint alone, and marks a stage that has too many
    await page.getByRole('button', { name: 'Stages', exact: true }).click()
    await page.getByRole('button', { name: 'Change board' }).click()
    const settings = page.getByRole('dialog', { name: 'Change the board' })
    await settings.getByLabel('Limit of Backlog').fill('1')
    await settings.getByLabel('Limit of Backlog').press('Enter')
    await expect(page.getByText('3 of 1, over the limit')).toBeAttached()
    await shoot('limit-settings')
    await page.keyboard.press('Escape')
    await page.getByLabel('Which tasks').selectOption('Sprint 1')
    await expect(page.getByRole('listitem', { name: 'Saw' })).toBeHidden()
    await expect(page.getByText('3 of 1, over the limit')).toBeVisible()
    await shoot('limit')
    await page.getByRole('button', { name: 'Actions for Measure' }).click()
    await page.getByRole('menuitem', { name: 'Move to Done' }).click()
    await expect(page.getByRole('region', { name: 'Done', exact: true }).getByText('Measure')).toBeVisible()

    await page.getByRole('button', { name: 'Plan', exact: true }).click()
    await one.getByRole('button', { name: 'Finish sprint' }).click()
    await page.getByRole('dialog', { name: 'Finish Sprint 1?' }).getByRole('button', { name: 'Finish sprint' }).click()
    const report = page.getByRole('region', { name: 'Finished sprints' })
    await expect(report).toContainText('1 of 2 tasks done')
    await expect(report).toContainText('Moved to Sprint 2Paint')
    await expect(page.getByRole('region', { name: 'Sprint 2', exact: true }).getByRole('listitem')).toHaveText([/Paint/])
    await shoot('plan-finished')
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('a task shows what it waits for and the bugs found in it', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      for (const title of ['Paint', 'Saw']) await window.shopfloor.tasks.create(project.id, { title, description: '' })
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/board`
    }, projectDir)
    const paint = page.getByRole('listitem', { name: 'Paint' })
    await paint.getByText('Paint').click()
    const dialog = page.getByRole('dialog', { name: 'Paint' })
    await dialog.getByLabel('Task to link').selectOption('Saw')
    await dialog.getByRole('button', { name: 'Add link' }).click()
    await expect(dialog.getByRole('listitem', { name: 'Saw' })).toContainText('Is blocked by')
    await dialog.getByLabel('New bug').fill('It drips')
    await dialog.getByLabel('New bug').press('Enter')
    await expect(dialog.getByRole('listitem', { name: 'It drips' })).toContainText('Backlog')
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/task-work.png` })
    await page.keyboard.press('Escape')
    await expect(paint).toContainText('Blocked by Saw')
    await expect(page.getByRole('listitem', { name: 'It drips' })).toContainText('Bug')
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/blocked.png` })
    await page.getByRole('button', { name: 'Actions for Saw' }).click()
    await page.getByRole('menuitem', { name: 'Move to Done' }).click()
    await expect(paint).not.toContainText('Blocked')
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('moving a task starts a pipeline, and it gets to Done only when everything is true', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const file = path.join(projectDir, 'shopfloor.yaml')
    const steps = `    steps:
      - type: run-shell
        name: look
        command: echo fine
`
    writeFileSync(file, readFileSync(file, 'utf8').replace(/ {4}steps:[\s\S]*?(?=environment)/, steps))
    await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      const { stages } = await window.shopfloor.board.addStage(project.id, 'Ready')
      await window.shopfloor.board.setMove(project.id, 'unchanged', 'done')
      for (const title of ['Paint', 'Saw']) await window.shopfloor.tasks.create(project.id, { title, description: '' })
      const [saw, paint] = (await window.shopfloor.tasks.list(project.id)).sort((a, b) => b.title.localeCompare(a.title))
      await window.shopfloor.board.linkTask(project.id, paint.id, { taskId: saw.id, kind: 'blocked-by' })
      if (stages.length !== 6) throw new Error('No new stage')
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/board`
    }, projectDir)
    const card = (column: string, name: string): ReturnType<typeof page.getByRole> => page.getByRole('region', { name: column, exact: true }).getByRole('listitem', { name })
    const move = async (name: string, to: string): Promise<void> => {
      await page.getByRole('button', { name: `Actions for ${name}` }).click()
      await page.getByRole('menuitem', { name: `Move to ${to}` }).click()
    }
    await page.getByRole('button', { name: 'Change board' }).click()
    await page.getByLabel('Stage that starts a pipeline').selectOption('Ready')
    await page.getByRole('button', { name: 'Add start' }).click()
    await expect(page.getByText('Moving a task to Ready starts default')).toBeVisible()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/rules.png` })
    await page.keyboard.press('Escape')

    // One that waits for another stays where it is put
    await move('Paint', 'Ready')
    await expect(page.getByText('"Paint" is in Ready, but nothing started: it waits for Saw.')).toBeVisible()
    await expect(card('Ready', 'Paint')).toBeVisible()

    await card('Backlog', 'Saw').getByText('Saw').click()
    await page.getByLabel('What must be true').fill('It is straight')
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
    await move('Saw', 'Ready')
    await expect(card('Needs you', 'Saw')).toContainText('Not done yet: “It is straight” is not ticked', { timeout: 20_000 })
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/held.png` })
    await page.getByRole('button', { name: 'Actions for Saw' }).click()
    await page.getByRole('menuitem', { name: 'Details' }).click()
    await page.getByLabel('It is straight', { exact: true }).check()
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
    await expect(card('Done', 'Saw')).toBeVisible()
    await page.getByRole('button', { name: 'Actions for Saw' }).click()
    await page.getByRole('menuitem', { name: 'Details' }).click()
    const moves = page.getByRole('region', { name: 'Moves' }).getByRole('listitem')
    await expect(moves).toHaveText([
      /^From Needs you to Done.*You changed what must be true$/,
      /^From Running to Needs you.*A run passed, but “It is straight” is not ticked$/,
      /^From Ready to Running.*A run started$/,
      /^From Backlog to Ready.*You moved it$/
    ])
    await moves.last().scrollIntoViewIfNeeded()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/moves.png` })
  } finally {
    await electronApp.close()
    await cleanup()
  }
})

test('tasks come in from a table and from Trello', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/board`
    }, projectDir)
    const open = async (file: string): Promise<void> => {
      await electronApp.evaluate(({ dialog }, picked) => {
        dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [picked] })
      }, file)
      await page.getByRole('button', { name: 'Import' }).click()
    }
    const table = path.join(projectDir, 'jobs.csv')
    writeFileSync(table, 'Job,Status,Hours\nPaint the door,Later,2\nOil the hinge,Done,1\n')
    await open(table)
    const dialog = page.getByRole('dialog', { name: 'Import tasks' })
    await expect(dialog.getByRole('region', { name: 'Left out' })).toContainText('The column Hours')
    await dialog.getByLabel('Hours').selectOption({ label: 'New: number' })
    await expect(dialog).toContainText('The board also gets the field Hours.')
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/import-table.png` })
    await dialog.getByRole('button', { name: 'Add 2 tasks' }).click()
    await expect(page.getByRole('region', { name: 'Later' })).toContainText('Paint the doorHours 2')
    await expect(page.getByRole('region', { name: 'Done', exact: true })).toContainText('Oil the hinge')

    await open(path.join(__dirname, '../src/main/tasks/import/__tests__/trello-board.json'))
    await expect(dialog).toContainText('4 tasks in trello-board.json, from Trello')
    await dialog.getByLabel('To Do').selectOption({ label: 'New stage' })
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/import-trello.png` })
    await expect(dialog.getByRole('region', { name: 'Tasks' }).getByRole('listitem').first()).toHaveText('MeasureTo Do')
    await dialog.getByRole('button', { name: 'Add 4 tasks' }).click()
    await expect(page.getByRole('region', { name: 'To Do' }).getByRole('listitem')).toHaveText([/Measure/, /Buy screws/])
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/imported.png` })
    await open(path.join(__dirname, '../src/main/tasks/import/__tests__/trello-board.json'))
    await expect(dialog.getByRole('button', { name: 'Nothing to add' })).toBeDisabled()
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
