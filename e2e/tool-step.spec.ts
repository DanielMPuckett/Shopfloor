import { expect } from '@playwright/test'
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
  } finally {
    // Windows can't delete the project's open database
    await electronApp.close()
    await cleanup()
  }
})
