import { statSync } from 'fs'
import { dirname, join } from 'path'
import { expect, it } from 'vitest'

// See scripts/terminal-helper.mjs. Without this, no terminal opens on macOS.
it.skipIf(process.platform === 'win32')('the program that opens terminals on macOS may be run', () => {
  for (const system of ['darwin-arm64', 'darwin-x64']) {
    const helper = join(dirname(require.resolve('node-pty/package.json')), 'prebuilds', system, 'spawn-helper')
    expect(statSync(helper).mode & 0o111).toBe(0o111)
  }
})
