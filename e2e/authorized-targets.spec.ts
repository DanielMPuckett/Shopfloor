import { rmSync } from 'fs'
import { expect } from '@playwright/test'
import { projectTargetsFolder, recordRefused } from '../src/main/authorized/store'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('a person records what security tools may work on, and sees what was refused', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  const folder = projectTargetsFolder(projectDir)
  try {
    // No tool with a target is built yet, so this attempt is written here
    recordRefused(folder, { at: new Date().toISOString(), tool: 'Network discovery scanner', action: 'Scan', target: '192.0.2.128', reason: '192.0.2.128 is not on the list of authorized targets.', pipeline: 'nightly', step: 'scan' })
    await page.evaluate(async (dir) => {
      const { id } = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${id}/settings`
    }, projectDir)
    const section = page.getByRole('region', { name: 'Authorized targets' })
    await expect(section.getByRole('list', { name: 'Refused attempts' })).toContainText('nightly pipeline')

    await section.getByLabel('Permission from').fill('Contract 12, signed by Ada')
    await section.getByLabel('First day').fill('2026-01-01')
    await section.getByLabel('Last day').fill('2026-01-31')
    await section.getByLabel('Targets', { exact: true }).fill('localhost\n192.0.2.0/25\n*.example.com')
    await section.getByRole('button', { name: 'Save targets' }).click()
    await expect(section.getByRole('alert')).toContainText('"*.example.com" is not a name')

    await section.getByLabel('Targets', { exact: true }).fill('localhost\n192.0.2.0/25')
    await section.getByRole('button', { name: 'Save targets' }).click()
    await expect(section.getByRole('list', { name: 'Where the names lead' })).toContainText(/127\.0\.0\.1|::1/)
    if (process.env.SHOTS != null) await section.screenshot({ path: `${process.env.SHOTS}/targets.png` })

    await page.reload()
    await expect(section.getByLabel('Targets', { exact: true })).toHaveValue('localhost\n192.0.2.0/25')
  } finally {
    await electronApp.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
    await cleanup()
  }
})
