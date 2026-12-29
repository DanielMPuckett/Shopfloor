import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { delimiter, join } from 'path'

// ---------------------------------------------------------------------------
// Makes `shopfloor` a command inside a step's shell. The installed app has no
// Node.js to rely on, so the command is a small script that starts the app's
// own program as Node.js. Only this process knows where that program is: an
// AppImage has another place on every start.
// ---------------------------------------------------------------------------

let folder: string | undefined

function sh(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`
}

/** `%` starts a variable in a batch file. */
function cmd(value: string): string {
  return `"${value.replaceAll('%', '%%')}"`
}

/** The same command as a program to start without a shell. */
export function shopfloorProgram(): { command: string; args: string[]; env: Record<string, string> } {
  return { command: process.execPath, args: [join(__dirname, 'cli.js')], env: { ELECTRON_RUN_AS_NODE: '1' } }
}

/** The folder with the command in it. Made again if it is gone: systems clean up temporary folders. */
export function shopfloorCommandFolder(program = process.execPath, cli = join(__dirname, 'cli.js')): string {
  const file = process.platform === 'win32' ? 'shopfloor.cmd' : 'shopfloor'
  if (folder != null && existsSync(join(folder, file))) return folder
  if (folder == null) {
    process.once('exit', () => {
      if (folder != null) rmSync(folder, { recursive: true, force: true })
    })
  }
  folder = mkdtempSync(join(tmpdir(), 'shopfloor-command-'))
  if (process.platform === 'win32') {
    writeFileSync(
      join(folder, file),
      // Batch files are read in the computer's old code page unless told otherwise
      ['@echo off', 'setlocal', 'chcp 65001 >nul', 'set ELECTRON_RUN_AS_NODE=1', `${cmd(program)} ${cmd(cli)} %*`, 'exit /b %errorlevel%', ''].join('\r\n')
    )
  }
  // On Windows too: Git Bash looks for a file without an extension
  writeFileSync(
    join(folder, 'shopfloor'),
    `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${sh(program)} ${sh(cli)} "$@"\n`,
    { mode: 0o755 }
  )
  return folder
}

/** The environment with the `shopfloor` command on its path. */
export function withShopfloorCommand(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  // Windows calls it Path, and a copy of the environment is case-sensitive
  const key = Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH'
  return { ...env, [key]: [shopfloorCommandFolder(), env[key]].filter(Boolean).join(delimiter) }
}
