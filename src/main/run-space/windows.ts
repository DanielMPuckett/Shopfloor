import { spawn } from 'child_process'
import { randomBytes } from 'crypto'
import { existsSync } from 'fs'
import { join } from 'path'
import { createInterface } from 'readline'
import { helperFolder } from './helpers'
import { ownPrograms, type SpaceSystem, type Watch } from './system'

const program = (helpers: string): string => join(helpers, 'srt-win', process.arch, 'srt-win.exe')

async function library(): Promise<{ srt: typeof import('@anthropic-ai/sandbox-runtime'); srtWin: ReturnType<typeof import('@anthropic-ai/sandbox-runtime')['resolveSrtWin']> }> {
  const srt = await import('@anthropic-ai/sandbox-runtime')
  return { srt, srtWin: srt.resolveSrtWin({ path: program(helperFolder()) }) }
}

/** Adds the account that commands run as, and the firewall rules for it. Windows asks the person for permission. */
export async function setUpWindows(): Promise<void> {
  const { srt, srtWin } = await library()
  // Without access to the person's own folder, which the library would otherwise give to every run space
  const { cancelled } = await srt.installWindowsSandboxAsync({ srtWin, skipProfileGrant: true })
  if (cancelled === true) throw new Error('Windows was not given permission, so nothing was changed.')
}

/**
 * Adds up the memory of a process and all it started, four times a second.
 * PowerShell takes seconds to start, so it does before the command and then
 * waits for the number of its process.
 */
const FOLLOW = `
$ErrorActionPreference = 'SilentlyContinue'
function Look { Get-CimInstance -Query 'SELECT ProcessId, ParentProcessId, PrivatePageCount FROM Win32_Process' }
$null = Look
[Console]::Out.WriteLine('ready')
$first = [uint32][Console]::In.ReadLine()
while ($true) {
  $children = @{}; $size = @{}
  foreach ($p in Look) { $size[$p.ProcessId] = $p.PrivatePageCount; if (-not $children.ContainsKey($p.ParentProcessId)) { $children[$p.ParentProcessId] = @() }; $children[$p.ParentProcessId] += $p.ProcessId }
  $total = 0; $seen = @{}; $queue = New-Object System.Collections.Queue; $queue.Enqueue($first)
  while ($queue.Count -gt 0) { $id = $queue.Dequeue(); if ($seen[$id]) { continue }; $seen[$id] = $true; $total += $size[$id]; foreach ($c in $children[$id]) { $queue.Enqueue($c) } }
  [Console]::Out.WriteLine($total)
  Start-Sleep -Milliseconds 250
}`

async function startFollowing(): Promise<{ follow: Watch['follow']; stop: () => void }> {
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(FOLLOW, 'utf16le').toString('base64')], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
  child.stdin.on('error', () => undefined)
  let onLine: (line: string) => void = () => undefined
  await new Promise<void>((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', () => reject(new Error('Windows PowerShell stopped, so the memory limit could not be kept.')))
    onLine = () => resolve()
    createInterface({ input: child.stdout }).on('line', (line) => onLine(line))
  })
  const stop = (): void => void child.kill()
  return {
    follow: (pid, onMemory) => {
      onLine = (line) => onMemory(Number(line) / 1024 ** 2)
      child.stdin.write(`${pid}\n`)
      // Windows itself ends all the others with the first one
      return async () => stop()
    },
    stop
  }
}

/** A line that sets a variable in cmd.exe. Its rules leave no way to write these characters. */
function setVariable(name: string, value: string): string {
  if (/["%\r\n]/.test(value)) throw new Error(`The variable ${name} can't have " or % or a line break in it on Windows.`)
  return `set "${name}=${value}"`
}

export const windows: SpaceSystem = {
  // The command runs as another account, which can't open the person's own folder in the first place
  hidden: [],
  programFolders: (env) => ownPrograms(env),
  readable: (read) => read,
  settings: (helpers) => ({ windows: { srtWin: { path: program(helpers) } } }),
  problem: async () => {
    const { srt, srtWin } = await library()
    const { user, wfp } = await srt.checkWindowsSandboxStatusAsync({ srtWin })
    return user.provisioned && wfp.state === 'installed' ? null : 'Windows has to be set up once for isolated run spaces. Choose Set up this computer in the Isolated run space, or run: shopfloor tool isolated-run-space set-up'
  },
  start: ({ argv }) => ({ program: argv[0], args: argv.slice(1) }),
  ownHome: (command, env) => {
    // In the folder of its own account, where nobody else can delete it
    const own = `%TEMP%\\space-${randomBytes(6).toString('hex')}`
    const variables = [`set "HOME=${own}\\home"`, `set "USERPROFILE=${own}\\home"`, `set "TEMP=${own}\\tmp"`, `set "TMP=${own}\\tmp"`, ...Object.entries(env).map(([name, value]) => setVariable(name, value))]
    return { command: [`mkdir "${own}\\home" "${own}\\tmp"`, ...variables, command].join('& '), tidy: `rmdir /s /q "${own}"` }
  },
  watch: async (_wrapped, { cwd, writable }) => {
    // A rule for a file that doesn't exist has no effect here, and this file holds the limits
    if (writable.some((folder) => folder === cwd) && !existsSync(join(cwd, 'shopfloor.yaml'))) throw new Error(`There is no shopfloor.yaml in ${cwd}. On Windows, a run space needs one, or a command could make it and choose its own limits.`)
    const { follow, stop } = await startFollowing()
    return { attach: () => undefined, finish: async () => stop(), programAt: () => undefined, follow }
  },
  startProblem: () => null,
  gaps: [
    'Windows doesn’t say which files a command was refused, or which addresses it tried without the proxy. Both are blocked, but only refused requests through the proxy are recorded.',
    'A command can also read folders that every account on this computer can read, such as most folders outside your own user folder.'
  ]
}
