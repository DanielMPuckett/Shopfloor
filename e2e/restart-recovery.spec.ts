import { test, expect, _electron as electron } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { spawn } from 'child_process'
import fs from 'fs/promises'
import path from 'path'
import { createTempProject } from './fixtures/temp-project'
import { createTempUserData } from './fixtures/user-data'

// Kills the real app mid-run and starts it again on the same data. The unit
// tests cover each recovery case; this covers that startup actually runs it.

const MAIN = path.join(process.cwd(), 'out/main/index.js')
const env = { ...process.env, NODE_ENV: 'test', ELECTRON_IS_DEV: '0', SHOPFLOOR_E2E: '1' }

async function launch(userDataArg: string): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({ args: [MAIN, userDataArg], env })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  return { app, page }
}

test('after a crash, the interrupted run fails and the queued run starts', async () => {
  const userData = createTempUserData()
  const { projectDir, cleanup } = await createTempProject()
  // A human gate keeps a run 'running' without needing a model.
  await fs.writeFile(
    path.join(projectDir, 'shopfloor.yaml'),
    `version: 1
project:
  name: test-project
  output:
    mode: local
pipelines:
  default:
    steps:
      - type: human-gate
        name: gate
        prompt: Continue?
`
  )

  let { app, page } = await launch(userData.arg)
  const statusOf = (projectId: string, taskId: string): Promise<string | undefined> =>
    page.evaluate(
      async ([pid, tid]) => {
        await window.shopfloor.tasks.list(pid)
        return (await window.shopfloor.runs.get(tid))?.status
      },
      [projectId, taskId]
    )
  const pausedRuns = (projectId: string): Promise<number> =>
    page.evaluate(
      async ([pid, dir]) => (await window.shopfloor.runs.getActivePauses(pid, dir)).length,
      [projectId, projectDir]
    )

  try {
    const { projectId, first, second } = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      const submit = async (title: string): Promise<string> => {
        const task = await window.shopfloor.tasks.create(project.id, { title, description: '' })
        await window.shopfloor.runs.submit(task.id, 'default')
        return task.id
      }
      return { projectId: project.id, first: await submit('first'), second: await submit('second') }
    }, projectDir)
    await expect.poll(() => pausedRuns(projectId)).toBe(1)
    expect(await statusOf(projectId, first)).toBe('running')
    expect(await statusOf(projectId, second)).toBe('queued')

    const exited = new Promise((resolve) => app.process().once('exit', resolve))
    app.process().kill('SIGKILL')
    await exited
    ;({ app, page } = await launch(userData.arg))

    expect(await statusOf(projectId, first)).toBe('failed')
    expect(await statusOf(projectId, second)).toBe('running')
    await expect.poll(() => pausedRuns(projectId)).toBe(1)

    // A second copy on the same data must quit instead of "recovering" the live run.
    const executable = await app.evaluate(() => process.execPath)
    const flags = process.platform === 'linux' ? ['--no-sandbox'] : []
    const copy = spawn(executable, [...flags, MAIN, userData.arg], { env, stdio: 'ignore' })
    const copyExit = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        copy.kill('SIGKILL')
        resolve('still running')
      }, 20000)
      copy.once('exit', (code) => {
        clearTimeout(timer)
        resolve(code)
      })
    })
    expect(copyExit).toBe(0)
    expect(await statusOf(projectId, second)).toBe('running')
  } finally {
    await app.close().catch(() => undefined)
    await cleanup()
    userData.cleanup()
  }
})
