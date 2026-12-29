import { expect, test as base } from '@playwright/test'
import { launchApp } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'
import { createTempUserData } from './fixtures/user-data'

base('images attached to a task open again after a restart', async () => {
  const userData = createTempUserData()
  const { projectDir, cleanup } = await createTempProject()
  let app = await launchApp(userData.arg)
  try {
    let page = await app.firstWindow()
    // Two with one name, as pasted images have.
    const png = await page.evaluate(() =>
      ['red', 'blue'].map((color) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 200 })
        const context = canvas.getContext('2d') as CanvasRenderingContext2D
        context.fillStyle = color
        context.fillRect(0, 0, 300, 200)
        return canvas.toDataURL('image/png')
      })
    )
    const id = await page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      window.location.hash = `#/projects/${project.id}/tasks`
      return project.id
    }, projectDir)
    await page.locator('input[type=file]').setInputFiles(
      png.map((url) => ({ name: 'image.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') }))
    )
    await page.getByTestId('task-title-input').fill('Match this picture')
    await page.getByTestId('task-description-input').fill('Colours too')
    await page.getByTestId('task-description-input').press('Control+Enter')
    await expect(page.getByRole('list', { name: 'Attached images' }).getByRole('img')).toHaveCount(2)

    await app.close()
    app = await launchApp(userData.arg)
    page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await page.evaluate((project) => (window.location.hash = `#/projects/${project}/tasks`), id)
    await page.getByRole('option', { name: /Match this picture/ }).click()
    const attached = page.getByRole('list', { name: 'Attached images' }).getByRole('img')
    await expect(attached).toHaveCount(2)
    expect(await attached.evaluateAll((all) => all.map((img) => (img as HTMLImageElement).src))).toEqual(png)

    await page.getByRole('button', { name: 'Open image.png' }).last().click()
    const opened = page.getByRole('dialog').getByRole('img', { name: 'image.png' })
    await expect(opened).toHaveJSProperty('src', png[1])
    await expect(opened).toHaveJSProperty('naturalWidth', 300)
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/images.png` })
  } finally {
    await app.close()
    await cleanup()
    userData.cleanup()
  }
})
