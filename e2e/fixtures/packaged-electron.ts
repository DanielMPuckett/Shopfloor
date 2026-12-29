/* eslint-disable react-hooks/rules-of-hooks */
import { test as base, _electron as electron } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { existsSync, readdirSync } from 'fs'
import path from 'path'
import { startFakeClaudeModel, type FakeClaudeModel } from '../../src/shared/testing/fake-claude-model'
import { createTempUserData } from './user-data'

// ---------------------------------------------------------------------------
// Locates the packaged (electron-builder) executable for the current platform,
// rather than launching the dev build via `electron out/main/index.js` the
// way e2e/fixtures/electron.ts does. This is what proves the ACTUAL built
// artifact launches, not just the source tree under the dev Electron binary.
// ---------------------------------------------------------------------------

function findPackagedExecutable(): string {
  const releaseDir = path.join(process.cwd(), 'release')
  if (!existsSync(releaseDir)) {
    throw new Error(
      `No release/ directory found — run "pnpm run package:win" (or :mac / :linux) first.`
    )
  }

  if (process.platform === 'win32') {
    const unpacked = path.join(releaseDir, 'win-unpacked')
    const exe = path.join(unpacked, 'Shopfloor.exe')
    if (existsSync(exe)) return exe
  } else if (process.platform === 'darwin') {
    const entries = readdirSync(releaseDir)
    // Both kinds of Mac are built. Test the one that this computer is.
    const own = process.arch === 'arm64' ? 'mac-arm64' : 'mac'
    const macDir = entries.find((e) => e === own) ?? entries.find((e) => e.startsWith('mac'))
    if (macDir != null) {
      const appPath = path.join(releaseDir, macDir, 'Shopfloor.app', 'Contents', 'MacOS', 'Shopfloor')
      if (existsSync(appPath)) return appPath
    }
  } else {
    const unpacked = path.join(releaseDir, 'linux-unpacked')
    const bin = path.join(unpacked, 'shopfloor')
    if (existsSync(bin)) return bin
  }

  throw new Error(
    `Could not locate a packaged executable under ${releaseDir} for platform ${process.platform}.`
  )
}

export const test = base.extend<{
  claudeModel: FakeClaudeModel
  electronApp: ElectronApplication
  page: Page
}>({
  claudeModel: async ({}, use) => {
    const model = await startFakeClaudeModel()
    await use(model)
    await model.stop()
  },
  electronApp: async ({ claudeModel }, use) => {
    const executablePath = findPackagedExecutable()
    const userData = createTempUserData()
    const app = await electron.launch({
      executablePath,
      args: [userData.arg],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        SHOPFLOOR_E2E: '1',
        ANTHROPIC_BASE_URL: claudeModel.url,
        ANTHROPIC_API_KEY: 'sk-test',
        CLAUDE_CONFIG_DIR: path.join(userData.dir, 'claude')
      }
    })
    await use(app)
    await app.close().catch(() => {
      // Already closed by the test itself (to release file locks before cleanup) — fine.
    })
    userData.cleanup()
  },
  page: async ({ electronApp }, use) => {
    const win = await electronApp.firstWindow()
    await win.waitForLoadState('domcontentloaded')
    await use(win)
  }
})

export { expect } from '@playwright/test'
