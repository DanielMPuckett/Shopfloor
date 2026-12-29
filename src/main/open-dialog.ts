import { dialog } from 'electron'
import { dirname, join } from 'path'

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

/** Asks where to save a file that starts out with this name; null when the person cancels. */
export async function pickSavePath(name: string, options: Electron.SaveDialogOptions): Promise<string | null> {
  // Some systems don't allow these in the name of a file.
  const safe = name.replace(/[<>:"/\\|?*\p{Cc}\s]+/gu, ' ').trim()
  const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: join(lastFolder ?? '', safe), ...options })
  if (canceled || filePath === '') return null
  lastFolder = dirname(filePath)
  return filePath
}
