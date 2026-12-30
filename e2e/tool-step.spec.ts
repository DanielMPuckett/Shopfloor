import { expect } from '@playwright/test'
import { readFileSync } from 'fs'
import path from 'path'
import { parse } from 'yaml'
import type { Edge, GraphNode } from '../src/shared/pipeline-types'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'
import { runToolSteps } from './fixtures/tool-steps'

test('a pipeline step runs a tool, and its result is kept with the run', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const passed = await runToolSteps(page, projectDir, 'It reads 21')
    expect(passed.status).toBe('success')
    expect(passed.steps.find((s) => s.stepName === 'check')?.result).toMatchObject({ action: 'check-ready', passed: true, summary: 'Ready to start: 1' })

    const failed = await runToolSteps(page, projectDir, null)
    expect(failed.status).toBe('failed')
    expect(failed.steps.find((s) => s.stepName === 'check')?.result).toMatchObject({ passed: false, summary: 'Not ready: 1 of 1' })

    // The flowchart shows the failed run, and each finished step what came of it
    await page.evaluate(async (dir) => {
      const project = (await window.shopfloor.projects.list()).find((p) => p.path === dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project?.id}/pipeline`
    }, projectDir)
    await expect(page.getByRole('region', { name: 'Run', exact: true })).toContainText('check: Not ready: 1 of 1')
    const result = page.getByRole('region', { name: 'Result' })
    await page.getByRole('button', { name: /^check, / }).click()
    await expect(result).toContainText('Not ready: 1 of 1')
    await page.getByRole('button', { name: /^make, / }).click()
    await expect(result).toContainText('Fix the sensor')

    // A tool is found by what it does, and joined to the step before it
    await page.getByRole('button', { name: 'Add step' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('searchbox').fill('ready')
    await dialog.getByRole('button', { name: /^Check that a task is ready/ }).click()
    await dialog.getByRole('button', { name: 'Add step' }).click()
    await expect(page.getByRole('button', { name: /^Work board and backlog, Tool/ })).toBeVisible()
    const saved = (): { nodes?: GraphNode[]; edges?: Edge[] } => parse(readFileSync(path.join(projectDir, 'shopfloor.yaml'), 'utf8')).pipelines.default
    await expect.poll(() => saved().nodes?.length).toBe(3)
    const added = saved().nodes?.find((n) => n.name === 'Work board and backlog')
    expect(added?.step).toMatchObject({ exec: 'shopfloor tool work-board-and-backlog check-ready' })
    expect(saved().edges?.find((e) => e.targetNodeId === added?.id)?.targetPortId).toBe('in-any')
  } finally {
    // Windows can't delete the project's open database
    await electronApp.close()
    await cleanup()
  }
})
