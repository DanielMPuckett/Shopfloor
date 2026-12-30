import { randomUUID } from 'crypto'
import { resolve } from 'path'
import { build } from 'esbuild'

/** The `shopfloor` command as one file, inside the project so that it finds its packages. Remove it afterwards. */
export async function buildCommand(): Promise<string> {
  const outfile = resolve(`node_modules/.cache/shopfloor-test/${randomUUID()}.cjs`)
  await build({ entryPoints: [resolve('src/main/cli.ts')], outfile, bundle: true, platform: 'node', format: 'cjs', packages: 'external', logLevel: 'error' })
  return outfile
}
