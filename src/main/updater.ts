import type { BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import { IPC_CHANNELS } from '@shared/ipc-types'
import { sendToWindow } from './send-to-window'

export interface UpdateCheckResult {
  available: boolean
  currentVersion: string
  latestVersion: string
}

/**
 * Pure semver-ish comparison (major.minor.patch), independent of
 * electron-updater's internals so it can be unit tested without a real
 * GitHub Releases round trip or a packaged build.
 */
export function isNewerVersion(current: string, latest: string): boolean {
  const parse = (v: string): number[] =>
    v
      .replace(/^v/, '')
      .split('.')
      .map((part) => Number.parseInt(part, 10) || 0)

  const [curMajor, curMinor, curPatch] = parse(current)
  const [latMajor, latMinor, latPatch] = parse(latest)

  if (latMajor !== curMajor) return latMajor > curMajor
  if (latMinor !== curMinor) return latMinor > curMinor
  return latPatch > curPatch
}

export async function checkForUpdate(currentVersion: string): Promise<UpdateCheckResult> {
  const result = await autoUpdater.checkForUpdates()
  const latestVersion = result?.updateInfo?.version ?? currentVersion
  return {
    available: isNewerVersion(currentVersion, latestVersion),
    currentVersion,
    latestVersion
  }
}

export async function downloadUpdate(): Promise<void> {
  await autoUpdater.downloadUpdate()
}

export function quitAndInstall(): void {
  autoUpdater.quitAndInstall()
}

export function configureAutoUpdater(win: BrowserWindow): void {
  autoUpdater.autoDownload = false
  autoUpdater.on('update-downloaded', () => {
    sendToWindow(win, IPC_CHANNELS.UPDATE_DOWNLOADED)
  })
}
