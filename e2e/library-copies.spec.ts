import { expect } from '@playwright/test'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('a library item goes into a project, and an old copy is updated after a look at the changes', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  try {
    const name = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.location.hash = '#/library'
      return project.name
    }, projectDir)
    const contents = (): Promise<string[]> =>
      page.evaluate(async (dir) => (await window.shopfloor.library.listLocalCopies(dir)).map((c) => c.content), projectDir)

    await page.getByRole('button', { name: 'New' }).click()
    await page.getByRole('menuitem', { name: 'Skill' }).click()
    await page.getByLabel('Skill name').fill('Reviewing')
    await page.getByLabel('Skill text').fill('Read it once.')
    await page.getByRole('button', { name: 'Add to library' }).click()

    const row = page.getByRole('listitem', { name })
    await row.getByRole('button', { name: 'Add to project' }).click()
    await expect(row.getByText('Up to date')).toBeVisible()
    expect(await contents()).toEqual(['Read it once.'])

    await page.getByLabel('Skill text').fill('Read it twice.')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Skill, version 2')).toBeVisible()
    await expect(row.getByText('Newer version available')).toBeVisible()
    expect(await contents()).toEqual(['Read it once.'])
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/library.png` })

    await row.getByRole('button', { name: 'See changes' }).click()
    await expect(page.getByRole('dialog').getByText('Read it once.')).toBeVisible()
    await expect(page.getByRole('dialog').getByText('Read it twice.')).toBeVisible()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/library-diff.png` })
    await page.getByRole('button', { name: 'Update copy' }).click()
    await expect(row.getByText('Up to date')).toBeVisible()
    expect(await contents()).toEqual(['Read it twice.'])
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
