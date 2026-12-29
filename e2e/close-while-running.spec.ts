import { expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('a run goes on when the window is closed, and shows in the next one', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const file = path.join(projectDir, 'shopfloor.yaml')
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replace(/ {6}- type: invoke-model\n.*\n.*\n/, '')
        .replace('command: echo "done"', 'command: node -e "setTimeout(() => console.log(\'finished\'), 3000)"')
    )
    // As on macOS, where the app stays open without a window.
    await electronApp.evaluate(({ app }) => {
      app.removeAllListeners('window-all-closed')
      app.on('window-all-closed', () => undefined)
    })
    const taskId = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      const task = await window.shopfloor.tasks.create(project.id, { title: 'Slow', description: 'x' })
      await window.shopfloor.runs.submit(task.id)
      return task.id
    }, projectDir)
    await expect.poll(() => page.evaluate(async (id) => (await window.shopfloor.runs.get(id))?.status, taskId)).toBe('running')

    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    await new Promise((resolve) => setTimeout(resolve, 1000))
    const opened = electronApp.waitForEvent('window')
    await electronApp.evaluate(({ app }) => app.emit('activate'))
    const next = await opened
    await next.waitForLoadState('domcontentloaded')
    const messages = await next.evaluate(
      async (id) =>
        new Promise((resolve) => {
          window.electron.ipcRenderer.on('run:completed', () => void window.shopfloor.runs.get(id).then((run) => resolve(run?.status)))
          setTimeout(() => void window.shopfloor.runs.get(id).then((run) => resolve(`not told: ${run?.status} ${run?.error}`)), 12000)
        }),
      taskId
    )
    expect(messages).toBe('success')
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
