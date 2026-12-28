import { execSync } from 'child_process'
import path from 'path'
import { test as smokeTest, expect } from './fixtures/electron'
import { test as e2eTest } from './fixtures/electron-app'
import { createTempProject } from './fixtures/temp-project'

// ---------------------------------------------------------------------------
// Smoke tests — basic structural checks (fast, no mock server needed)
// ---------------------------------------------------------------------------

smokeTest.describe('Walking Skeleton', () => {
  smokeTest('app launches and shows empty state', async ({ page }) => {
    // Verify the app loaded — Electron apps use the file: protocol so title may be empty;
    // check the empty-state element is present instead
    await expect(page.locator('[data-testid="empty-state"]')).toBeVisible({ timeout: 10000 })
    // The heading text signals that no projects have been registered yet
    await expect(page.getByText(/no projects registered yet/i)).toBeVisible({ timeout: 5000 })
  })

  smokeTest('top bar renders with correct structure', async ({ page }) => {
    // M3-06: Sidebar.tsx was replaced by the always-visible TopBar
    // (vertical icon rail) + the per-project ProjectBar.
    await expect(page.locator('[data-testid="top-bar"]')).toBeVisible({ timeout: 10000 })
  })

  smokeTest('app-shell root element is present', async ({ page }) => {
    await expect(page.locator('[data-testid="app-shell"]')).toBeVisible({ timeout: 10000 })
  })

  smokeTest('command palette opens with Ctrl+K and closes with Escape', async ({ page }) => {
    // Wait for app shell to be ready
    await expect(page.locator('[data-testid="app-shell"]')).toBeVisible({ timeout: 10000 })

    await page.keyboard.press('Control+k')
    await expect(page.locator('[data-testid="command-palette"]')).toBeVisible({ timeout: 5000 })

    await page.keyboard.press('Escape')
    await expect(page.locator('[data-testid="command-palette"]')).not.toBeVisible({ timeout: 5000 })
  })

  smokeTest('no unhandled console errors on startup', async ({ electronApp }) => {
    const errors: string[] = []
    const page = await electronApp.firstWindow()
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })
    await page.waitForLoadState('domcontentloaded')
    // Allow a small settle time for any deferred initialization
    await page.waitForTimeout(1000)
    expect(errors).toHaveLength(0)
  })
})

smokeTest.describe('Project Registration', () => {
  smokeTest('open project button is visible in empty state', async ({ page }) => {
    await expect(page.locator('[data-testid="empty-state"]')).toBeVisible({ timeout: 10000 })
    const openBtn = page.getByRole('button', { name: /open project/i })
    await expect(openBtn).toBeVisible()
  })
})

// ---------------------------------------------------------------------------
// Happy-path E2E test — register project, submit task, pipeline runs, branch
// ---------------------------------------------------------------------------

e2eTest.describe('Pipeline Happy Path', () => {
  e2eTest(
    'walking skeleton: register → task → pipeline → branch',
    async ({ page, electronApp }) => {
      // 1. Create a temp git project with shopfloor.yaml + local bare origin
      const { projectDir, cleanup } = await createTempProject()

      try {
        // 2. Register the project via the renderer IPC bridge and trigger a
        //    store refresh so the sidebar picks it up without a page reload.
        await page.evaluate(async (dir) => {
          await window.shopfloor.projects.register(dir)
          window.dispatchEvent(new CustomEvent('shopfloor:refresh-projects'))
        }, projectDir)

        // 3. Wait for the project to appear in the project list. Projects are
        //    named after their folder, not shopfloor.yaml's project.name.
        const slug = path.basename(projectDir).toLowerCase().replace(/\s+/g, '-')
        const projectItem = page.getByTestId(`sidebar-project-${slug}`)
        await expect(projectItem).toBeVisible({ timeout: 10000 })

        // 4. Click the project to navigate to the tasks page
        await projectItem.click()

        // 5. Wait for the task submission form to be visible
        await expect(page.getByTestId('task-title-input')).toBeVisible({ timeout: 5000 })

        // 6. Fill the task form and submit with Ctrl+Enter
        await page.getByTestId('task-title-input').fill('Hello World Task')
        await page.getByTestId('task-description-input').fill('Write a hello world function')
        // Focus must be on the description textarea for the Ctrl+Enter shortcut to fire
        await page.getByTestId('task-description-input').press('Control+Enter')

        // 7. Wait for the pipeline to complete — the Mission HUD header says so.
        //    (A failed run shows "Run failed" instead.)
        await expect(page.getByText('Run complete', { exact: true }).first()).toBeVisible({
          timeout: 30000
        })

        // The page says what was made, since it is not in the project folder.
        await expect(page.getByTestId('run-files')).toContainText('hello.txt (added)')
        await expect(page.getByTestId('open-work')).toBeVisible()

        // 8. Verify that the shopfloor branch was pushed to the bare origin remote.
        //    writeBranchOutput pushes origin/<branch> even though it then deletes
        //    the local branch during worktree cleanup, so we check remote refs.
        const remoteBranches = execSync('git branch -r', {
          cwd: projectDir,
          encoding: 'utf8'
        })
        const branch = /\S*shopfloor\/run-\S+/.exec(remoteBranches)?.[0]
        expect(branch).toBeDefined()
        // The work on it is the model's own: it asked for this file to be written.
        expect(execSync(`git show ${branch}:hello.txt`, { cwd: projectDir, encoding: 'utf8' })).toBe('hello')
      } finally {
        // Close the app first: Windows can't delete the project's open database.
        await electronApp.close()
        await cleanup()
      }
    }
  )
})
