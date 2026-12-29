import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { expect } from '@playwright/test'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('a person makes a part, changes it and chooses which design takes the change', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  const shot = async (name: string): Promise<void> => {
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/parts-${name}.png` })
  }
  const parts = path.join(projectDir, 'shopfloor-library', 'parts')
  try {
    await page.evaluate(async (dir) => {
      await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = '#/library'
    }, projectDir)
    await page.getByRole('region', { name: 'For tools' }).getByRole('button', { name: 'parts' }).click()
    await page.getByRole('button', { name: 'Four-pin sensor' }).click()
    await expect(page.getByRole('img', { name: 'Symbol of Four-pin sensor' })).toBeVisible()
    await shot('built-in')

    await page.getByRole('button', { name: 'New part' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Soil sensor')
    await page.getByRole('button', { name: 'Add pin' }).click()
    await page.getByLabel('Name of pin 1').fill('Signal')
    await shot('new')
    await page.getByRole('button', { name: 'Save part' }).click()
    await expect(page.getByText('This project, version 1')).toBeVisible()
    const [file] = readdirSync(parts)
    const text = readFileSync(path.join(parts, file), 'utf8')
    expect(text).toContain('name: Soil sensor')

    // No tool makes designs yet, so this one is written here
    const value = text.slice(text.indexOf('name:')).trimEnd().split('\n').map((line) => `      ${line}`).join('\n')
    for (const name of ['door', 'gate']) {
      writeFileSync(path.join(projectDir, `${name}.circuit.yaml`), `name: ${name}\nlibrary:\n  part:\n    ${path.parse(file).name}:\n${value}\n`)
    }
    await page.getByRole('button', { name: 'Edit' }).click()
    await page.getByLabel('Value').fill('Capacitive')
    await page.getByRole('button', { name: 'Save part' }).click()
    await page.getByRole('checkbox', { name: /door\.circuit\.yaml/ }).check()
    await shot('update')
    await page.getByRole('button', { name: 'Update 1 design' }).click()
    await expect(page.getByText('Keeps version 1')).toHaveCount(1)
    expect(readFileSync(path.join(projectDir, 'door.circuit.yaml'), 'utf8')).toContain('Capacitive')
    expect(readFileSync(path.join(projectDir, 'gate.circuit.yaml'), 'utf8')).not.toContain('Capacitive')
    await shot('used')

    await page.getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByRole('dialog').getByText(/gate\.circuit\.yaml/)).toBeVisible()
    await page.getByRole('button', { name: 'Delete anyway' }).click()
    await expect(page.getByRole('button', { name: 'Soil sensor' })).toHaveCount(0)
    expect(existsSync(path.join(parts, file))).toBe(false)
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
