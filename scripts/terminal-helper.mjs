// On macOS, node-pty starts every terminal through a small program, spawn-helper.
// Its package has that program without the permission to run, so no terminal opens.
// This gives it the permission, before the app is started or packed.
import { chmodSync, existsSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const prebuilds = join(dirname(createRequire(import.meta.url).resolve('node-pty/package.json')), 'prebuilds')
for (const system of existsSync(prebuilds) ? readdirSync(prebuilds) : []) {
  const helper = join(prebuilds, system, 'spawn-helper')
  if (existsSync(helper)) chmodSync(helper, 0o755)
}
