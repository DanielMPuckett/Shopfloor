/* eslint-disable react-hooks/rules-of-hooks */
import { test as base, _electron as electron } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import path from 'path'
import { startMockOllama } from './mock-ollama'
import type { MockOllamaServer } from './mock-ollama'
import { createTempUserData } from './user-data'
import { useWindowSize } from './electron'

// A test fixture that launches the built Electron app with a mock Ollama
// server injected via OLLAMA_BASE_URL.  Use this fixture for integration /
// happy-path E2E tests that exercise the pipeline runner end-to-end.
//
// The `use` parameter here is Playwright's fixture `use`, not a React hook —
// the react-hooks/rules-of-hooks rule is disabled for this file.
export const test = base.extend<{
  mockOllama: MockOllamaServer
  electronApp: ElectronApplication
  page: Page
}>({
  // Start a mock Ollama server and expose its port to the other fixtures.
  mockOllama: async ({}, use) => {
    const handle = await startMockOllama()
    await use(handle)
    await handle.stop()
  },

  // Launch the built Electron app with the mock Ollama URL in its env.
  electronApp: async ({ mockOllama }, use) => {
    const userData = createTempUserData()
    const app = await electron.launch({
      args: [path.join(process.cwd(), 'out/main/index.js'), userData.arg],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        ELECTRON_IS_DEV: '0',
        SHOPFLOOR_E2E: '1',
        // A real one only for the test that asks for it (real-agents.yml)
        OLLAMA_BASE_URL: process.env.REAL_OLLAMA_URL ?? `http://127.0.0.1:${mockOllama.port}`
      }
    })
    await use(app)
    await app.close().catch(() => {
      // Already closed by the test itself — fine.
    })
    userData.cleanup()
  },

  // Return the first (and only) renderer window.
  page: async ({ electronApp }, use) => {
    const win = await electronApp.firstWindow()
    await win.waitForLoadState('domcontentloaded')
    await useWindowSize(electronApp)
    await use(win)
  }
})

export { expect } from '@playwright/test'
