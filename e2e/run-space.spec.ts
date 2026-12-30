import { expect } from '@playwright/test'
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import path from 'path'
import { parse } from 'yaml'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('a person runs a command with limits, allows what it needs and goes back to a snapshot', async ({ page, electronApp }) => {
  test.setTimeout(120_000)
  const { projectDir, cleanup } = await createTempProject()
  const outside = path.join(realpathSync.native(homedir()), `run-space-e2e-${process.pid}.txt`)
  const shot = async (name: string): Promise<void> => {
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/run-space-${name}.png` })
  }
  // The command's programs are the same on every system
  const program = (code: string): void => writeFileSync(path.join(projectDir, 'try.js'), code)
  try {
    writeFileSync(outside, 'from outside')
    await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/board`
    }, projectDir)
    await page.getByRole('button', { name: 'Tools', exact: true }).click()
    await shot('tools')
    await page.getByRole('link', { name: /^Isolated run space/ }).click()
    if (process.platform === 'win32') await page.getByRole('button', { name: 'Set up this computer' }).click()

    const run = page.getByRole('button', { name: 'Run', exact: true })
    const output = page.getByRole('log', { name: 'Output' })
    const command = page.getByLabel('Command', { exact: true })

    // Shows what is printed at once, and stops when asked
    program(`console.log('began'); setInterval(() => {}, 1000)`)
    await command.fill('node try.js')
    await run.click()
    await expect(output).toContainText('began', { timeout: 60_000 })
    await page.getByRole('button', { name: 'Stop' }).click()
    await expect(page.getByText('Stopped by a person')).toBeVisible({ timeout: 20_000 })

    // Windows doesn't record files, so an address stands in for them there
    const needs = process.platform === 'win32' ? 'example.com:80' : outside
    program(`const http = require('http'); const fs = require('fs')
      if (process.platform !== 'win32') { try { console.log(fs.readFileSync(${JSON.stringify(outside)}, 'utf8')) } catch (e) { console.log('refused') } }
      else { const p = new URL(process.env.HTTP_PROXY); http.get({ host: p.hostname, port: p.port, path: 'http://example.com/', agent: new http.Agent(), headers: { 'Proxy-Authorization': 'Basic ' + Buffer.from(decodeURIComponent(p.username + ':' + p.password)).toString('base64') } }, (r) => { console.log('refused', r.statusCode); r.resume() }) }`)
    await run.click()
    await expect(output).toContainText('refused', { timeout: 60_000 })
    const attempts = page.getByRole('region', { name: 'Blocked attempts' })
    await expect(attempts).toContainText(needs, { timeout: 20_000 })
    await shot('blocked')
    await attempts.getByRole('button', { name: `Allow ${needs}` }).click()
    await shot('allow')
    await page.getByRole('dialog').getByRole('button', { name: 'Allow' }).click()
    await expect(attempts).toContainText('Allowed now')
    const limits = parse(readFileSync(path.join(projectDir, 'shopfloor.yaml'), 'utf8')).run_space
    expect(limits).toEqual(process.platform === 'win32' ? { network: ['example.com:80'] } : { read: [`~/${path.basename(outside)}`] })
    if (process.platform !== 'win32') {
      await run.click()
      await expect(output).toContainText('from outside', { timeout: 60_000 })
      await expect(page.getByText('Ended with code 0. It tried nothing outside its limits')).toBeVisible({ timeout: 20_000 })
    }

    // Edited limits only hold once they are saved
    await page.getByLabel('Minutes').fill('0')
    await expect(run).toBeDisabled()
    await page.getByRole('button', { name: 'Save limits' }).click()
    await expect(page.getByRole('form', { name: 'Limits' }).getByRole('alert')).toContainText('Minutes')
    await page.getByLabel('Minutes').fill('5')
    await page.getByRole('button', { name: 'Save limits' }).click()
    await expect(run).toBeEnabled()

    await page.getByLabel('Name of the new snapshot').fill('Before')
    await page.getByRole('region', { name: 'Snapshots' }).getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('listitem', { name: 'Before' })).toBeVisible()
    program(`require('fs').writeFileSync('made.txt', 'x')`)
    await run.click()
    await expect.poll(() => existsSync(path.join(projectDir, 'made.txt')), { timeout: 60_000 }).toBe(true)
    await expect(run).toBeEnabled({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Actions for Before' }).click()
    await page.getByRole('menuitem', { name: 'Go back to it' }).click()
    await expect(page.getByRole('region', { name: 'Deleted, because they are new' })).toContainText('made.txt')
    await expect(page.getByRole('region', { name: 'Put back as they were' })).toContainText('try.js')
    await shot('go-back')
    await page.getByRole('dialog').getByRole('button', { name: 'Go back' }).click()
    await expect(page.getByRole('dialog')).toBeHidden({ timeout: 20_000 })
    expect(existsSync(path.join(projectDir, 'made.txt'))).toBe(false)
  } finally {
    rmSync(outside, { force: true })
    await electronApp.close()
    await cleanup()
  }
})

test('a pipeline step is set to run in the run space', async ({ page, electronApp }) => {
  test.setTimeout(90_000)
  const { projectDir, cleanup } = await createTempProject()
  try {
    await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/pipeline`
    }, projectDir)
    await page.getByRole('button', { name: 'Add step' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Run a command' }).click()
    await page.getByRole('checkbox', { name: 'Isolated run space' }).check()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/run-space-step.png` })
    const steps = (): Array<{ type: string; run_space?: boolean }> =>
      (parse(readFileSync(path.join(projectDir, 'shopfloor.yaml'), 'utf8')).pipelines.default.nodes ?? []).map((n: { step: object }) => n.step)
    await expect.poll(() => steps().some((step) => step.run_space === true)).toBe(true)
    await page.getByRole('checkbox', { name: 'Isolated run space' }).uncheck()
    await expect.poll(() => steps().some((step) => 'run_space' in step)).toBe(false)
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
