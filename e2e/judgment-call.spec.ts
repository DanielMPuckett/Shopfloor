import { expect } from '@playwright/test'
import fs from 'fs/promises'
import path from 'path'
import { test } from './fixtures/electron-app'
import { createTempProject } from './fixtures/temp-project'

// A judgment-call gate opens after its step has finished, so no later event for
// that step takes the buttons away. Answering the gate has to.
const GATES = [
  { name: 'approving a judgment call removes its buttons', command: 'echo review', rule: 'kind: judgment-call', reason: null },
  { name: 'a broken rule passes only with a reason', command: 'exit 1', rule: 'kind: fallback, condition: { source: check }', reason: 'Known issue' }
]

for (const gate of GATES) test(gate.name, async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  await fs.writeFile(
    path.join(projectDir, 'shopfloor.yaml'),
    `version: 1
project:
  name: test-project
  output:
    mode: local
pipelines:
  default:
    nodes:
      - id: review
        name: review
        step: { type: run-shell, name: review, command: ${gate.command} }
        inputPorts: [{ id: in, type: any, minItems: 0 }]
        outputPorts: [{ id: out, type: any }]
        rules:
          - { id: looks-right, ${gate.rule}, tier: overridable, governanceScope: both }
      - id: after
        name: after
        step: { type: run-shell, name: after, command: echo after }
        inputPorts: [{ id: in, type: any }]
        outputPorts: [{ id: out, type: any }]
        rules: []
    edges:
      - { id: e1, sourceNodeId: review, sourcePortId: out, targetNodeId: after, targetPortId: in }
    entryPoints:
      - { id: entry, kind: manual, targetNodeId: review }
`
  )

  try {
    const { projectId, taskId } = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      const task = await window.shopfloor.tasks.create(project.id, { title: 'judge', description: '' })
      await window.shopfloor.runs.submit(task.id, 'default')
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      return { projectId: project.id, taskId: task.id }
    }, projectDir)
    await expect(page.getByTestId(`sidebar-project-${path.basename(projectDir).toLowerCase()}`)).toBeVisible()
    await page.evaluate(
      ([pid, tid]) => {
        window.location.hash = `#/projects/${pid}/tasks?taskId=${tid}`
      },
      [projectId, taskId]
    )

    const approve = page.getByTestId('human-gate-approve')
    await expect(approve).toBeVisible()
    await approve.click()
    if (gate.reason != null) {
      await expect(page.getByText('Say why first')).toBeVisible()
      await page.getByLabel('Why it may pass').fill(gate.reason)
      await approve.click()
    }

    const status = (): Promise<string | undefined> =>
      page.evaluate(
        async ([pid, tid]) => {
          await window.shopfloor.tasks.list(pid)
          return (await window.shopfloor.runs.get(tid))?.status
        },
        [projectId, taskId]
      )
    await expect.poll(status).toBe('success')
    await expect(approve).toHaveCount(0)
    await expect(page.getByTestId('human-gate-reject')).toHaveCount(0)
  } finally {
    // Close the app first: Windows can't delete the project's open database.
    await electronApp.close()
    await cleanup()
  }
})
