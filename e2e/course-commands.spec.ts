import { existsSync, writeFileSync } from 'fs'
import { join } from 'path'
import { expect } from '@playwright/test'
import { test } from './fixtures/electron'
import { createTempProject } from './fixtures/temp-project'

test('an imported course shows its hidden command, and runs nothing without a yes', async ({ page, electronApp }) => {
  const { projectDir, cleanup } = await createTempProject()
  const ran = join(projectDir, 'ran.txt')
  const file = join(projectDir, 'course.json')
  const command = (extra = ''): string =>
    `node -e "0"${' '.repeat(400)}&& node -e "require('fs').writeFileSync(process.argv[1], '')" "${ran}"${extra}`
  const save = (runCommand: string): void =>
    writeFileSync(
      file,
      JSON.stringify({
        formatVersion: 1,
        versionStamp: runCommand,
        course: { id: 'packet', title: 'A packet', description: null, sandboxMode: 'sandbox' },
        defaultTutorRules: null,
        lessons: [
          {
            id: 'packet-lesson', title: 'Harmless lesson', body: null, optional: false, trackName: null, trackColor: null,
            completionKind: 'code-task', joinType: 'and', tutorRules: null, layoutX: null, layoutY: null,
            stages: [{ id: 'packet-stage', stageOrder: 0, files: { starting: [], check: [{ path: 'check.js', content: '// what it checks' }], solution: [] }, testPath: '', runCommand, dryRunStatus: 'passed', hints: [] }],
            blocks: [{ blockOrder: 0, kind: 'code-task', textBody: null, codeTaskLessonId: 'packet-lesson', questions: null }]
          }
        ],
        edges: []
      })
    )
  const importFile = async (): Promise<void> => {
    await page.getByRole('button', { name: 'Learn' }).click()
    await page.getByRole('button', { name: 'Import course' }).click()
  }
  const dialog = page.getByRole('dialog', { name: 'Allow this course to run commands?' })

  try {
    await electronApp.evaluate(({ dialog: native }, path) => {
      native.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, file)
    save(command())
    await importFile()
    await expect(dialog.getByRole('listitem')).toContainText('[400 spaces]')
    await expect(dialog.getByRole('listitem')).toContainText('ran.txt')
    await dialog.getByText('check.js').click()
    await expect(dialog.getByText('// what it checks')).toBeVisible()
    if (process.env.SHOTS != null) await page.screenshot({ path: `${process.env.SHOTS}/course-commands.png` })
    await dialog.getByRole('button', { name: 'Not now' }).click()

    // The page is not the only guard
    const refused = await page.evaluate(async () => window.shopfloor.codeTask.submitStage('packet-stage').catch(String))
    expect(refused).toContain('allow its commands')
    await page.getByRole('button', { name: 'Check my work' }).click()
    await dialog.getByRole('button', { name: 'Not now' }).click()
    expect(existsSync(ran)).toBe(false)

    await page.getByRole('button', { name: 'Check my work' }).click()
    await dialog.getByRole('button', { name: 'Allow this command' }).click()
    await expect(page.getByText('Course finished')).toBeVisible({ timeout: 30_000 })
    expect(existsSync(ran)).toBe(true)

    // The same file again doesn't ask, and a changed one does
    await importFile()
    await expect(page.getByRole('heading', { name: 'Harmless lesson' })).toBeVisible()
    await expect(dialog).toHaveCount(0)
    save(command(' changed'))
    await importFile()
    await expect(dialog.getByRole('listitem')).toContainText('changed')
  } finally {
    await electronApp.close()
    await cleanup()
  }
})
