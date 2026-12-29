import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockCheckForUpdates = vi.fn()
const mockDownloadUpdate = vi.fn()
const mockQuitAndInstall = vi.fn()
const mockOn = vi.fn()

vi.mock('electron-updater', () => ({
  autoUpdater: {
    autoDownload: true,
    checkForUpdates: (...args: unknown[]) => mockCheckForUpdates(...args),
    downloadUpdate: (...args: unknown[]) => mockDownloadUpdate(...args),
    quitAndInstall: (...args: unknown[]) => mockQuitAndInstall(...args),
    on: (...args: unknown[]) => mockOn(...args)
  }
}))

import { checkForUpdate, downloadUpdate, quitAndInstall, configureAutoUpdater } from '../updater'

describe('checkForUpdate', () => {
  beforeEach(() => {
    mockCheckForUpdates.mockReset()
  })

  it('offers the next preview', async () => {
    mockCheckForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.2.0-beta.2' } })
    expect(await checkForUpdate('0.2.0-beta.1')).toEqual({
      available: true,
      currentVersion: '0.2.0-beta.1',
      latestVersion: '0.2.0-beta.2'
    })
  })

  it('offers nothing when this is the newest version', async () => {
    mockCheckForUpdates.mockResolvedValue({ isUpdateAvailable: false, updateInfo: { version: '0.1.0' } })
    expect(await checkForUpdate('0.1.0')).toEqual({ available: false, currentVersion: '0.1.0', latestVersion: '0.1.0' })
  })

  it('offers nothing when the app was not installed, so nothing was looked up', async () => {
    mockCheckForUpdates.mockResolvedValue(null)
    expect(await checkForUpdate('0.1.0')).toEqual({ available: false, currentVersion: '0.1.0', latestVersion: '0.1.0' })
  })
})

describe('downloadUpdate / quitAndInstall / configureAutoUpdater', () => {
  it('downloadUpdate delegates to autoUpdater.downloadUpdate', async () => {
    mockDownloadUpdate.mockResolvedValue(undefined)
    await downloadUpdate()
    expect(mockDownloadUpdate).toHaveBeenCalled()
  })

  it('quitAndInstall delegates to autoUpdater.quitAndInstall', () => {
    quitAndInstall()
    expect(mockQuitAndInstall).toHaveBeenCalled()
  })

  it('configureAutoUpdater registers an update-downloaded listener', () => {
    mockOn.mockReset()
    const fakeWin = { webContents: { send: vi.fn() } } as unknown as Parameters<typeof configureAutoUpdater>[0]
    configureAutoUpdater(fakeWin)
    expect(mockOn).toHaveBeenCalledWith('update-downloaded', expect.any(Function))
  })
})
