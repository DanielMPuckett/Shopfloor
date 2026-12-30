import { app, BrowserWindow, clipboard, powerMonitor } from 'electron'
import { join } from 'path'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import { sendToWindow } from '../send-to-window'
import { forgetImport } from './transfer'
import { systemKeeper } from './system-keeper'
import { Vault } from './vault'
import { vaultPath } from './vault-file'

let vault: Vault | undefined

/** Tells every page that something about the vault changed, but not what. */
export const vaultChanged = (): void => BrowserWindow.getAllWindows().forEach((win) => sendToWindow(win, IPC_CHANNELS.VAULT_CHANGED))

/** The vault of this person. The app's own tests never open the real one. Only the app has it open: commands and agents get what it hands them. */
export const appVault = (): Vault => (vault ??= new Vault(systemKeeper, () => {
  // What was read from a file has the same secrets in it
  if (vault?.unlocked !== true) forgetImport()
  vaultChanged()
}, process.env['SHOPFLOOR_E2E'] != null ? join(app.getPath('userData'), 'vault.json') : vaultPath()))

/** Whoever comes to the computer after the person left it finds the vault locked. */
export function lockWhenAway(): void {
  const lock = (): void => appVault().lock()
  powerMonitor.on('suspend', lock)
  powerMonitor.on('lock-screen', lock)
}

const COPIED_FOR_SECONDS = 30
let copied: { value: string; timer: NodeJS.Timeout } | undefined

/** Puts a value on the clipboard for a short time. */
export async function copyForAWhile(value: string): Promise<number> {
  clearTimeout(copied?.timer)
  await clipboard.writeText(value)
  copied = { value, timer: setTimeout(() => void clearCopied(), COPIED_FOR_SECONDS * 1000) }
  return COPIED_FOR_SECONDS
}

/** Leaves what the person copied since then. */
export async function clearCopied(): Promise<void> {
  const last = copied
  if (last == null) return
  copied = undefined
  clearTimeout(last.timer)
  if ((await clipboard.readText()) === last.value) clipboard.clear()
}
