import { writeFileSync } from 'fs'
import path from 'path'
import type { Page } from '@playwright/test'
import type { WaveStep } from '../../src/shared/ipc-types'

/**
 * Runs a pipeline whose first step makes a task and whose second one has the
 * Work board check it with the `shopfloor` command.
 */
export async function runToolSteps(page: Page, projectDir: string, doneWhen: string | null): Promise<{ status: string; steps: WaveStep[] }> {
  const task = { title: 'Fix the sensor', description: 'It reads 0', ...(doneWhen != null ? { doneWhen: [{ text: doneWhen }] } : {}) }
  writeFileSync(
    path.join(projectDir, 'make-task.cjs'),
    `require('fs').writeFileSync(process.env.SHOPFLOOR_OUTPUT_ITEMS_PATH, ${JSON.stringify(JSON.stringify({ out: [{ type: 'task', value: task }] }))})\n`
  )
  writeFileSync(
    path.join(projectDir, 'shopfloor.yaml'),
    `version: 1
project:
  name: test-project
  output:
    mode: local
pipelines:
  default:
    steps:
      - type: custom
        name: make
        exec: node ${JSON.stringify(path.join(projectDir, 'make-task.cjs')).replaceAll('\\\\', '/')}
      - type: custom
        name: check
        exec: shopfloor tool work-board-and-backlog check-ready
`
  )
  return page.evaluate(async (dir) => {
    const project = await window.shopfloor.projects.register(dir)
    const task = await window.shopfloor.tasks.create(project.id, { title: 'Try a tool', description: '' })
    const { runId } = await window.shopfloor.runs.submit(task.id, 'default')
    for (;;) {
      const run = await window.shopfloor.runs.get(task.id)
      if (run?.status === 'success' || run?.status === 'failed') {
        return { status: run.status, steps: await window.shopfloor.waves.getSteps(runId, dir) }
      }
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }, projectDir)
}
