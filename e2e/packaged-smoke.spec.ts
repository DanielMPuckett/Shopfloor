import { execSync, spawnSync } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'fs'
import path from 'path'
import type { Page } from '@playwright/test'
import type { ClaudeAnswer } from '../src/shared/testing/fake-claude-model'
import { test, expect } from './fixtures/packaged-electron'
import { createTempProject } from './fixtures/temp-project'
import { runToolSteps } from './fixtures/tool-steps'

const releaseDirExists = existsSync(path.join(process.cwd(), 'release'))

// ---------------------------------------------------------------------------
// Packaging smoke test — drives the ACTUAL electron-builder output (not the
// dev build), per ticket #4's acceptance criteria: "app opens, a project can
// be registered, a task can be submitted."
//
// Not run as part of the normal `pnpm test:e2e` suite — it requires a
// `release/` build to exist first (`pnpm run package:win` etc.). Run via
// `pnpm run smoke:packaged`.
// ---------------------------------------------------------------------------

// Windows has no sandbox for commands, so there Shopfloor refuses this one.
const writeHello: ClaudeAnswer =
  process.platform === 'win32'
    ? { type: 'tool_use', name: 'Write', input: { file_path: 'hello.txt', content: 'hello' } }
    : { type: 'tool_use', name: 'Bash', input: { command: 'echo hello > hello.txt', description: 'Write a file' } }

function programsIn(anthropicPackages: string): string[] {
  return readdirSync(anthropicPackages)
    .flatMap((name) => ['claude', 'claude.exe'].map((file) => path.join(anthropicPackages, name, file)))
    .filter((file) => existsSync(file))
}

function sha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

test.describe('Packaged build smoke test', () => {
  test.skip(!releaseDirExists, 'No release/ build found — run "pnpm run package:win" (or :mac / :linux) first')

  test('Claude Code is in the app exactly as Anthropic published it', async ({ electronApp }) => {
    const resources = await electronApp.evaluate(() => process.resourcesPath)
    const inApp = programsIn(path.join(resources, 'app.asar.unpacked', 'node_modules', '@anthropic-ai'))
    expect(inApp).toHaveLength(1)

    const sdk = realpathSync(path.join(process.cwd(), 'node_modules', '@anthropic-ai', 'claude-agent-sdk'))
    const published = path.join(path.dirname(sdk), path.relative(path.join(resources, 'app.asar.unpacked', 'node_modules', '@anthropic-ai'), inApp[0]))
    expect(sha256(inApp[0])).toBe(sha256(published))
  })

  test('app opens, a project can be registered, a task can be submitted', async ({ page, electronApp }) => {
    // 1. App opens — empty state is visible
    await expect(page.locator('[data-testid="empty-state"]')).toBeVisible({ timeout: 15000 })

    // 2. Register a project
    const { projectDir, cleanup } = await createTempProject()
    // Project registration names the project after the folder's basename (see
    // PROJECTS_REGISTER in src/main/ipc/handlers.ts), not shopfloor.yaml's
    // project.name — the sidebar's data-testid slug follows that same name.
    const slug = path.basename(projectDir).toLowerCase().replace(/\s+/g, '-')
    try {
      await page.evaluate(async (dir) => {
        await window.shopfloor.projects.register(dir)
        window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
      }, projectDir)

      await expect(page.getByTestId(`sidebar-project-${slug}`)).toBeVisible({ timeout: 10000 })
      await page.getByTestId(`sidebar-project-${slug}`).click()

      // 3. A task can be submitted. We stop short of asserting the pipeline
      // actually runs — that requires a live Ollama server, out of scope for
      // a packaging smoke test. The form clearing its fields on success
      // (TaskSubmitForm.tsx's handleSubmit) is enough signal that
      // tasks.create() round-tripped through the packaged app's IPC/DB layer.
      await expect(page.getByTestId('task-title-input')).toBeVisible({ timeout: 5000 })
      await page.getByTestId('task-title-input').fill('Packaging smoke test task')
      await page.getByTestId('task-description-input').fill('Verify the packaged build works')
      await page.getByTestId('task-description-input').press('Control+Enter')

      await expect(page.getByTestId('task-title-input')).toHaveValue('', { timeout: 10000 })
    } finally {
      // Close the packaged app (and its SQLite handles, and any worktree git
      // processes it spawned) before deleting the temp project dir — on
      // Windows, the fixture's own teardown runs AFTER this finally block, so
      // without this the files are still locked and cleanup() fails with
      // EBUSY. Even after close(), Windows can hold a file handle open for a
      // brief moment longer, so retry a few times before giving up.
      await electronApp.close()
      for (let attempt = 1; attempt <= 5; attempt++) {
        try {
          await cleanup()
          break
        } catch (err) {
          if (attempt === 5) throw err
          await new Promise((resolve) => setTimeout(resolve, 500))
        }
      }
    }
  })

  test('the code editor opens a file and requests nothing from the internet', async ({ page, electronApp }) => {
    const { projectDir, cleanup } = await createTempProject()
    writeFileSync(path.join(projectDir, 'notes.json'), '{ "a": 1 }\n')
    try {
      const requests: string[] = []
      const failures: string[] = []
      page.on('request', (request) => {
        if (/^(https?|wss?):/.test(request.url())) requests.push(request.url())
      })
      // The editor says so here when its background workers don't start.
      page.on('console', (message) => {
        if (/worker/i.test(message.text())) failures.push(message.text())
      })
      page.on('pageerror', (error) => failures.push(error.message))
      await page.evaluate(async (dir) => {
        const project = await window.shopfloor.projects.register(dir)
        window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
        window.location.hash = `#/projects/${project.id}/code`
      }, projectDir)
      await page.getByText('notes.json', { exact: true }).click()
      await expect(page.locator('.monaco-editor').first()).toContainText('"a": 1')
      await page.getByRole('button', { name: 'Diff' }).click()
      await expect(page.locator('.monaco-diff-editor').first()).toContainText('"a": 1')
      // One for JSON, and the editor's own.
      await expect.poll(() => page.workers().length).toBeGreaterThan(1)
      expect(failures).toEqual([])
      expect(requests).toEqual([])
    } finally {
      await electronApp.close()
      await cleanup()
    }
  })

  // Claude is a program of its own inside the installed app, and once could not
  // be started there at all. Only its model is a stand-in here.
  test('Claude starts and changes a file', async ({ page, electronApp, claudeModel }) => {
    const { projectDir, cleanup } = await createTempProject()
    claudeModel.answers.push(writeHello)
    try {
      const branchName = await runClaude(page, projectDir, 'claude-sonnet-5-5')
      expect(execSync(`git show ${branchName}:hello.txt`, { cwd: projectDir, encoding: 'utf8' })).toContain('hello')
    } finally {
      // Close the app first: Windows can't delete the project's open database.
      await electronApp.close()
      await cleanup()
    }
  })

  // Only some of the text recognition's files are put in the installed app.
  test('text in an attached image reaches a model that can\'t see images', async ({ page, electronApp, claudeModel }) => {
    const { projectDir, cleanup } = await createTempProject()
    const image = readFileSync(path.join(__dirname, '../src/main/__tests__/fixtures/ocr-sample.png'))
    claudeModel.answers.push(writeHello)
    try {
      await runClaude(page, projectDir, 'claude-without-vision', [
        { name: 'error.png', dataUrl: `data:image/png;base64,${image.toString('base64')}` }
      ])
      // The requests are too long to show when this fails.
      expect(claudeModel.requests.some((request) => request.includes('Payment failed: card expired'))).toBe(true)
    } finally {
      await electronApp.close()
      await cleanup()
    }
  })

  // The installed app itself runs the command, since the computer may have no Node.js.
  test('a pipeline step runs one of the tools', async ({ page, electronApp }) => {
    const { projectDir, cleanup } = await createTempProject()
    try {
      const run = await runToolSteps(page, projectDir, 'It reads 21')
      expect(run.steps.find((s) => s.stepName === 'check')?.result).toMatchObject({ passed: true })
      expect(run.status).toBe('success')
    } finally {
      await electronApp.close()
      await cleanup()
    }
  })

  // Both need files that only they use: the thread that reads a capture, and the letters of a PDF
  test('a capture opens, and a schematic becomes a PDF', async ({ page, electronApp }) => {
    const { projectDir, cleanup } = await createTempProject()
    try {
      const capture = await page.evaluate(async (dir) => {
        const project = await window.shopfloor.projects.register(dir)
        await window.shopfloor.schematics.create(project.id, 'Lamp')
        return window.shopfloor.captures.sample(project.id, 'sample')
      }, projectDir)
      expect(capture).toMatchObject({ packets: 44, failed: 3 })
      const { program, app } = await electronApp.evaluate(({ app }) => ({ program: process.execPath, app: app.getAppPath() }))
      const { stdout, stderr } = spawnSync(program, [path.join(app, 'out/main/cli.js'), 'tool', 'schematic-editor', 'export', '--as=pdf', '--to=made'], { cwd: projectDir, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' })
      expect({ stdout, stderr }).toMatchObject({ stderr: '' })
      const [pdf] = readdirSync(path.join(projectDir, 'made')).filter((file) => file.endsWith('.pdf'))
      expect(readFileSync(path.join(projectDir, 'made', pdf)).subarray(0, 5).toString()).toBe('%PDF-')
    } finally {
      await electronApp.close()
      await cleanup()
    }
  })

  test('a command runs in an isolated run space', async ({ electronApp }) => {
    const { projectDir, cleanup } = await createTempProject()
    try {
      const { program, app } = await electronApp.evaluate(({ app }) => ({ program: process.execPath, app: app.getAppPath() }))
      const tool = (...args: string[]): { stdout: string; stderr: string } =>
        spawnSync(program, [path.join(app, 'out/main/cli.js'), 'tool', 'isolated-run-space', ...args], { cwd: projectDir, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' })
      if (process.platform === 'win32') expect(tool('set-up').stderr).toBe('')
      const { stdout, stderr } = tool('run', process.platform === 'win32' ? '--command=type shopfloor.yaml& curl -s http://example.com' : '--command=cat shopfloor.yaml; curl -s http://example.com')
      expect(stderr).toBe('')
      expect(stdout).toContain('version: 1')
      expect(stdout).toContain(`✗ example.com:80: host is not on the allow list${process.platform === 'linux' ? ', by curl' : ''}`)
    } finally {
      await electronApp.close()
      await cleanup()
    }
  })
})

/** Runs a task with one Claude step, and returns the branch with its result. */
async function runClaude(
  page: Page,
  projectDir: string,
  model: string,
  images: Array<{ name: string; dataUrl: string }> = []
): Promise<string> {
  writeFileSync(
    path.join(projectDir, 'shopfloor.yaml'),
    `version: 1
project:
  name: test-project
  output:
    mode: local
pipelines:
  default:
    steps:
      - type: invoke-model
        name: agent
        model: anthropic/${model}
`
  )
  const taskId = await page.evaluate(
    async ({ dir, images }) => {
      const project = await window.shopfloor.projects.register(dir)
      const task = await window.shopfloor.tasks.create(project.id, { title: 'Claude', description: '', images })
      await window.shopfloor.runs.submit(task.id, 'default')
      return task.id
    },
    { dir: projectDir, images }
  )
  const run = (): Promise<{ status?: string; error?: string | null; branchName?: string | null }> =>
    page.evaluate(async (id) => (await window.shopfloor.runs.get(id)) ?? {}, taskId)
  await expect.poll(async () => (await run()).status, { timeout: 30000 }).toMatch(/success|failed/)
  expect((await run()).error ?? null).toBeNull()
  // The branch is saved shortly after the run counts as a success.
  await expect.poll(async () => (await run()).branchName, { timeout: 30000 }).toBeTruthy()
  return (await run()).branchName as string
}
