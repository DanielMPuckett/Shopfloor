import type { BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import { IPC_CHANNELS } from '@shared/ipc-types'
import { sendToWindow } from './send-to-window'

export interface UpdateCheckResult {
  available: boolean
  currentVersion: string
  latestVersion: string
}

export async function checkForUpdate(currentVersion: string): Promise<UpdateCheckResult> {
  const result = await autoUpdater.checkForUpdates()
  const latestVersion = result?.updateInfo?.version ?? currentVersion
  return {
    // The library compares the whole version, so it also finds the next of two previews.
    available: result?.isUpdateAvailable ?? false,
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
