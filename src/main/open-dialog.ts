import { dialog } from 'electron'
import { dirname } from 'path'

let lastFolder: string | undefined

/**
 * Asks for one file or folder; null when the person cancels. Electron opens
 * every dialog in Downloads unless told otherwise, so this starts where the
 * last one ended.
 */
export async function pickPath(options: Electron.OpenDialogOptions): Promise<string | null> {
  const result = await dialog.showOpenDialog({ defaultPath: lastFolder, ...options })
  const picked = result.canceled ? undefined : result.filePaths[0]
  if (picked == null) return null
  lastFolder = dirname(picked)
  return picked
}
