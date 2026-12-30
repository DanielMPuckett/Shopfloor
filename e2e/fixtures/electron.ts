/* eslint-disable react-hooks/rules-of-hooks */
import { test as base, _electron as electron } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import path from 'path'
import { createTempUserData } from './user-data'

/** Starts the built app. `userData` is its --user-data-dir argument, so a test can start it again with the same data. */
export function launchApp(userData: string): Promise<ElectronApplication> {
  return electron.launch({
    args: [path.join(process.cwd(), 'out/main/index.js'), userData],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      ELECTRON_IS_DEV: '0',
      SHOPFLOOR_E2E: '1',
      OLLAMA_BASE_URL: process.env.TEST_OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434',
    },
  })
}

/** The screens of GitHub's Windows and macOS computers are small. WINDOW=1008x690 shows here what they show. */
export async function useWindowSize(app: ElectronApplication): Promise<void> {
  const [width, height] = (process.env.WINDOW ?? '').split('x').map(Number)
  if (height > 0) await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size[0], size[1]), [width, height])
}

// A fixture that launches the built Electron app.
// The `use` parameter here is Playwright's fixture `use`, not a React hook —
// the react-hooks/rules-of-hooks rule is disabled for this file.
export const test = base.extend<{
  electronApp: ElectronApplication
  page: Page
}>({
  electronApp: async ({}, use) => {
    const userData = createTempUserData()
    const app = await launchApp(userData.arg)
    await use(app)
    await app.close()
    userData.cleanup()
  },
  page: async ({ electronApp }, use) => {
    const win = await electronApp.firstWindow()
    await win.waitForLoadState('domcontentloaded')
    await useWindowSize(electronApp)
    await use(win)
  },
})

export { expect } from '@playwright/test'
