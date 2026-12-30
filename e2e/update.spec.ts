import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'child_process'
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import path from 'path'
import { createTempProject } from './fixtures/temp-project'

// Installs an older Shopfloor, works with it, installs the new one over it, and
// checks that nothing is lost. OLD_INSTALLERS and NEW_INSTALLERS are the folders
// with the installers. It really installs the app and uses its real data folder,
// because that is what an update could damage, so it's for the checks on GitHub.

const { OLD_INSTALLERS, NEW_INSTALLERS } = process.env

const DATA = {
  win32: path.join(process.env.APPDATA ?? '', 'shopfloor'),
  darwin: path.join(homedir(), 'Library/Application Support/shopfloor'),
  linux: path.join(process.env.XDG_CONFIG_HOME ?? path.join(homedir(), '.config'), 'shopfloor')
}[process.platform as 'win32' | 'darwin' | 'linux']

const HOME = mkdtempSync(path.join(tmpdir(), 'shopfloor-install-'))

/** Installs the app the way a person or the updater does, and returns the program to start. */
function install(folder: string): string {
  const installer = (ending: RegExp): string => {
    const name = readdirSync(folder).find((file) => ending.test(file))
    if (name == null) throw new Error(`No installer in ${folder}`)
    return path.resolve(folder, name)
  }
  if (process.platform === 'win32') {
    execFileSync(installer(/Setup.*\.exe$/), ['/S'])
    return path.join(process.env.LOCALAPPDATA ?? '', 'Programs/shopfloor/Shopfloor.exe')
  }
  if (process.platform === 'darwin') {
    const disk = path.join(HOME, 'disk')
    const app = path.join(HOME, 'Shopfloor.app')
    execFileSync('hdiutil', ['attach', installer(process.arch === 'arm64' ? /arm64\.dmg$/ : /\d\.dmg$/), '-nobrowse', '-mountpoint', disk])
    rmSync(app, { recursive: true, force: true, maxRetries: 5 })
    execFileSync('cp', ['-R', path.join(disk, 'Shopfloor.app'), app])
    execFileSync('hdiutil', ['detach', disk, '-force'])
    return path.join(app, 'Contents/MacOS/Shopfloor')
  }
  const app = path.join(HOME, 'Shopfloor.AppImage')
  copyFileSync(installer(/\.AppImage$/), app)
  chmodSync(app, 0o755)
  return app
}

async function open(program: string): Promise<{ app: ElectronApplication; page: Page; version: string }> {
  const app = await electron.launch({
    executablePath: program,
    // Not every computer has what an AppImage needs to run without unpacking itself.
    env: { ...process.env, NODE_ENV: 'test', SHOPFLOOR_E2E: '1', APPIMAGE_EXTRACT_AND_RUN: '1' }
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  return { app, page, version: await page.evaluate(() => window.shopfloor.app.getVersion()) }
}

test('projects, tasks and runs survive an update', async () => {
  test.skip(OLD_INSTALLERS == null || NEW_INSTALLERS == null, 'OLD_INSTALLERS and NEW_INSTALLERS are not set')
  test.setTimeout(300_000)
  if (existsSync(DATA)) throw new Error(`This computer already has Shopfloor data, in ${DATA}. This test would change it.`)

  const { projectDir, cleanup } = await createTempProject()
  const settings = path.join(projectDir, 'shopfloor.yaml')
  writeFileSync(
    settings,
    `# A comment of my own
version: 1
project:
  name: test-project
  output:
    mode: local
pipelines:
  default:
    steps:
      - type: run-shell
        name: greet
        command: echo hello > hello.txt
`
  )
  const written = readFileSync(settings, 'utf8')
  let running: ElectronApplication | undefined
  try {
    const old = await open(install(OLD_INSTALLERS as string))
    running = old.app
    const made = await old.page.evaluate(async (dir) => {
      const project = await window.shopfloor.projects.register(dir)
      const task = await window.shopfloor.tasks.create(project.id, { title: 'Say hello', description: 'Before the update' })
      await window.shopfloor.runs.submit(task.id, 'default')
      return { projectId: project.id, taskId: task.id }
    }, projectDir)
    const readRun = (page: Page): Promise<{ status?: string; branchName?: string | null } | null> =>
      page.evaluate((id) => window.shopfloor.runs.get(id), made.taskId)
    await expect.poll(async () => (await readRun(old.page))?.status, { timeout: 30_000 }).toBe('success')
    await expect.poll(async () => (await readRun(old.page))?.branchName, { timeout: 30_000 }).toBeTruthy()
    const before = await readRun(old.page)
    await old.app.close()

    const updated = await open(install(NEW_INSTALLERS as string))
    running = updated.app
    expect(updated.version).toBe((JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version)
    const after = await updated.page.evaluate(async ({ projectId }) => {
      const projects = await window.shopfloor.projects.list()
      return { projects: projects.map(({ id, path }) => ({ id, path })), tasks: await window.shopfloor.tasks.list(projectId) }
    }, made)
    expect(after.projects.map(({ id }) => id)).toEqual([made.projectId])
    expect(after.tasks).toMatchObject([{ id: made.taskId, title: 'Say hello', description: 'Before the update' }])
    expect(await readRun(updated.page)).toMatchObject({ ...before })
    expect(readFileSync(settings, 'utf8')).toBe(written)

    await updated.page.evaluate((id) => (window.location.hash = `#/projects/${id}/tasks`), made.projectId)
    await expect(updated.page.getByRole('option', { name: /Say hello/ })).toBeVisible()
    process.stdout.write(`Updated from ${old.version} to ${updated.version} on ${process.platform}. Nothing was lost.\n`)
  } finally {
    await running?.close().catch(() => {})
    await cleanup()
    const options = { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }
    rmSync(HOME, options)
    rmSync(DATA, options)
  }
})
