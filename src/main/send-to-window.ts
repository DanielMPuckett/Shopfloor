import { BrowserWindow } from 'electron'

/** The part of a window that this needs. */
export interface PageOwner {
  webContents: { send: (channel: string, ...args: unknown[]) => void }
  isDestroyed?: () => boolean
}

/**
 * Tells the page in `win` something. On macOS the app stays open when its
 * window is closed, and a run goes on: what it reports then goes to the window
 * that was opened since, if any.
 */
export function sendToWindow(win: PageOwner, channel: string, ...args: unknown[]): void {
  try {
    win.webContents.send(channel, ...args)
  } catch (err) {
    if (win.isDestroyed?.() !== true) throw err
    for (const open of BrowserWindow.getAllWindows()) open.webContents.send(channel, ...args)
  }
}
