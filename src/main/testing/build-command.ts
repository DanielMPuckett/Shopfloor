import { randomUUID } from 'crypto'
import { resolve } from 'path'
import { build } from 'esbuild'

/** The `shopfloor` command as one file, inside the project so that it finds its packages. Remove it afterwards. */
export async function buildCommand(): Promise<string> {
  const outfile = resolve(`node_modules/.cache/shopfloor-test/${randomUUID()}.cjs`)
  await build({
    entryPoints: [resolve('src/main/cli.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    logLevel: 'error',
    // As the app's own build does for this format
    define: { 'import.meta.url': 'fileUrl' },
    banner: { js: "const fileUrl = require('url').pathToFileURL(__filename).href" }
  })
  return outfile
}
