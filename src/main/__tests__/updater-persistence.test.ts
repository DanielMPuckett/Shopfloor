import { describe, it, expect, vi } from 'vitest'
import { join } from 'path'

// ---------------------------------------------------------------------------
// Regression guard for docs/RELEASING.md's persistence-across-update check:
// the global database must resolve under Electron's userData directory,
// which an app update (the auto-updater, or re-running an installer over an
// existing install) never touches — never under the app's own install/
// resources directory, which an update replaces wholesale.
// ---------------------------------------------------------------------------

const mockGetPath = vi.fn((name: string) => (name === 'userData' ? '/tmp/fake-user-data' : `/tmp/fake-${name}`))

vi.mock('electron', () => ({
  app: { getPath: (...args: [string]) => mockGetPath(...args), getVersion: vi.fn(() => '0.1.0') },
  ipcMain: { handle: vi.fn() }
}))

// Same reason as handlers.test.ts: a partial 'electron' mock crashes the
// Vitest worker when electron-updater pulls in real Electron internals.
vi.mock('electron-updater', () => ({
  autoUpdater: { autoDownload: true, checkForUpdates: vi.fn(), downloadUpdate: vi.fn(), quitAndInstall: vi.fn(), on: vi.fn() }
}))

const mockGetDatabase = vi.fn().mockReturnValue({})
vi.mock('../db/database', () => ({
  getDatabase: (...args: unknown[]) => mockGetDatabase(...args)
}))

import { initHandlers } from '../ipc/handlers'

describe('global database path (release-persistence guard)', () => {
  it('opens the global database under app.getPath("userData"), not an app-install-relative path', () => {
    initHandlers()

    expect(mockGetPath).toHaveBeenCalledWith('userData')
    expect(mockGetDatabase).toHaveBeenCalledWith(join('/tmp/fake-user-data', 'shopfloor.db'), 'global')
  })
})
