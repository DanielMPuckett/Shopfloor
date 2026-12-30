import { realpathSync } from 'fs'
import { createRequire } from 'module'
import { dirname, join } from 'path'

/** Where sandbox-runtime keeps its own programs. The installed app has them outside its archive, or they couldn't start. */
export function helperFolder(): string {
  const main = createRequire(import.meta.url).resolve('@anthropic-ai/sandbox-runtime')
  const folder = join(dirname(main), '..', 'vendor').replace(/([\\/])app\.asar(?=[\\/])/, '$1app.asar.unpacked')
  return realpathSync.native(folder)
}
