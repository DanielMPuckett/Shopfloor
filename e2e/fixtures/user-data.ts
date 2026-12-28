import { mkdtempSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'

/**
 * A fresh app-data folder for one launch, so tests start from an empty
 * database and never touch the developer's own Shopfloor data.
 */
export function createTempUserData(): { dir: string; arg: string; cleanup: () => void } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'shopfloor-user-data-'))
  return {
    dir,
    arg: `--user-data-dir=${dir}`,
    // Retries cover Windows holding file handles briefly after the app closes.
    cleanup: () => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}
