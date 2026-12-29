import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { delimiter, join } from 'path'

// Checks are small Node.js programs, and somebody who is new to programming has
// no Node.js. Electron contains it, so a `node` that starts that one is put at the
// end of PATH. A Node.js that the person installed is found first.

let made: string | undefined

function folderWithNode(): string {
  if (made != null) return made
  const folder = mkdtempSync(join(tmpdir(), 'shopfloor-node-'))
  if (process.platform === 'win32') {
    writeFileSync(join(folder, 'node.cmd'), `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${process.execPath}" %*\r\n`)
  } else {
    const program = `'${process.execPath.replaceAll("'", `'\\''`)}'`
    writeFileSync(join(folder, 'node'), `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${program} "$@"\n`)
    chmodSync(join(folder, 'node'), 0o700)
  }
  process.once('exit', () => rmSync(folder, { recursive: true, force: true }))
  made = folder
  return folder
}

/** The environment for a check, in which `node` always works. */
export function withNode(env: NodeJS.ProcessEnv, platform = process.platform): NodeJS.ProcessEnv {
  if (platform !== 'win32') return { ...env, PATH: joined(env.PATH) }
  // Windows ignores case in names, so it may be there as Path, as PATH, or as both.
  // Of names that differ only in case, Node.js passes on the first in this order.
  const isPath = (key: string): boolean => key.toUpperCase() === 'PATH'
  const [used] = Object.keys(env).filter(isPath).sort()
  const others = Object.entries(env).filter(([key]) => !isPath(key))
  return { ...Object.fromEntries(others), PATH: joined(used != null ? env[used] : undefined) }
}

function joined(path: string | undefined): string {
  return [path, folderWithNode()].filter(Boolean).join(delimiter)
}
