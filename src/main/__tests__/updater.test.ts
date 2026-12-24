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

import { isNewerVersion, checkForUpdate, downloadUpdate, quitAndInstall, configureAutoUpdater } from '../updater'

describe('isNewerVersion', () => {
  it('returns true when the latest major/minor/patch is greater', () => {
    expect(isNewerVersion('0.1.0', '0.2.0')).toBe(true)
    expect(isNewerVersion('0.1.0', '1.0.0')).toBe(true)
    expect(isNewerVersion('0.1.0', '0.1.1')).toBe(true)
  })

  it('returns false when versions are equal or the latest is older', () => {
    expect(isNewerVersion('0.1.0', '0.1.0')).toBe(false)
    expect(isNewerVersion('0.2.0', '0.1.0')).toBe(false)
  })

  it('handles a leading "v" prefix', () => {
    expect(isNewerVersion('v0.1.0', 'v0.2.0')).toBe(true)
  })
})

describe('checkForUpdate', () => {
  beforeEach(() => {
    mockCheckForUpdates.mockReset()
  })

  it('reports an update available against a mocked newer GitHub Releases response', async () => {
    mockCheckForUpdates.mockResolvedValue({ updateInfo: { version: '0.2.0' } })

    const result = await checkForUpdate('0.1.0')

    expect(result).toEqual({ available: true, currentVersion: '0.1.0', latestVersion: '0.2.0' })
  })

  it('no-ops when the mocked GitHub Releases response is the same version', async () => {
    mockCheckForUpdates.mockResolvedValue({ updateInfo: { version: '0.1.0' } })

    const result = await checkForUpdate('0.1.0')

    expect(result).toEqual({ available: false, currentVersion: '0.1.0', latestVersion: '0.1.0' })
  })

  it('no-ops when the mocked GitHub Releases response is an older version', async () => {
    mockCheckForUpdates.mockResolvedValue({ updateInfo: { version: '0.0.9' } })

    const result = await checkForUpdate('0.1.0')

    expect(result.available).toBe(false)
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
