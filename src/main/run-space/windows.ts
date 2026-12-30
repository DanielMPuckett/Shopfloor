import { execFile, spawn } from 'child_process'
import { randomBytes } from 'crypto'
import { existsSync, mkdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { basename, dirname, join, sep } from 'path'
import { promisify } from 'util'
import { createInterface } from 'readline'
import { helperFolder } from './helpers'
import { ownPrograms, type SpaceSystem, type Watch } from './system'

const run = promisify(execFile)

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
  // Tries whether the network is really closed. The first time, Windows also makes the folder of the new
  // account, and keeps the whole computer busy: better now than in the middle of a run. It can take longer
  // than the library waits, and is there the second time.
  await srt.verifyWindowsWfpEgress({ srtWin }).catch(() => srt.verifyWindowsWfpEgress({ srtWin }))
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

/** Nothing but `showWay` gives someone these two rights alone. */
const showsItself = async (folder: string): Promise<boolean> =>
  run('icacls.exe', [folder], { windowsHide: true }).then(({ stdout }) => /\((?:S,RA|RA,S)\)/.test(stdout), () => false)

/**
 * Gives an account two rights to some folders, and to nothing in them. icacls
 * does the same, but goes through every file inside, also when none of them
 * gets anything: in the person's own folder that takes a minute, and everything
 * else on the computer waits. SetFileSecurity changes the folder alone.
 */
const SHOW = `
$ErrorActionPreference = 'Stop'
$given = [Console]::In.ReadToEnd() | ConvertFrom-Json
$set = Add-Type -PassThru -Namespace Shopfloor -Name Files -MemberDefinition '[DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool SetFileSecurityW(string name, int what, byte[] descriptor);'
$who = New-Object System.Security.Principal.SecurityIdentifier($given.sid)
foreach ($folder in $given.folders) {
  try {
    $now = [System.IO.Directory]::GetAccessControl($folder, 'Access').GetSecurityDescriptorBinaryForm()
    $descriptor = New-Object System.Security.AccessControl.RawSecurityDescriptor($now, 0)
    $list = $descriptor.DiscretionaryAcl
    # What is refused comes first, and what the folder has from the one above it comes last
    $at = 0
    while ($at -lt $list.Count -and -not $list[$at].IsInherited -and $list[$at].AceQualifier -eq 'AccessDenied') { $at++ }
    $list.InsertAce($at, (New-Object System.Security.AccessControl.CommonAce('None', 'AccessAllowed', 0x100080, $who, $false, $null)))
    $descriptor.SetFlags($descriptor.ControlFlags -bor [System.Security.AccessControl.ControlFlags]::DiscretionaryAclAutoInheritRequired)
    $bytes = New-Object byte[] $descriptor.BinaryLength
    $descriptor.GetBinaryForm($bytes, 0)
    $null = $set::SetFileSecurityW($folder, 4, $bytes)
  } catch { }
}`

export async function showFolders(sid: string, folders: string[]): Promise<void> {
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SHOW, 'utf16le').toString('base64')], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true })
  child.stdin.on('error', () => undefined)
  // Other letters would not arrive as they are
  child.stdin.end(JSON.stringify({ sid, folders }).replace(/[^\x20-\x7e]/g, (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, '0')}`))
  await new Promise<void>((done) => child.once('error', () => done()).once('close', () => done()))
}

/**
 * Node.js and others look at each folder on the way to a file. In the person's
 * own folder that is refused, so it is allowed here: only to see that they are
 * there, not what is in them. Looked at again afterwards, as another program
 * that changes a folder above can undo it.
 */
async function showWay(paths: string[]): Promise<void> {
  const home = homedir()
  const folders = new Set<string>()
  for (const path of paths) for (let up = dirname(path); up.startsWith(home + sep); up = dirname(up)) folders.add(up)
  const { srt, srtWin } = await library()
  const sid = (await srt.checkWindowsSandboxStatusAsync({ srtWin })).user.groupSid
  if (sid == null) return
  const stillHidden = async (): Promise<string[]> => {
    const shown = await Promise.all([...folders].map(async (folder) => ((await showsItself(folder)) ? null : folder)))
    return shown.filter((folder) => folder != null).sort((a, b) => a.length - b.length)
  }
  let hidden = await stillHidden()
  for (let tries = 0; tries < 2 && hidden.length > 0; tries++) {
    await showFolders(sid, hidden)
    hidden = await stillHidden()
  }
  // Where PowerShell may not do that. Folders of another account can't be changed at all: then a command says itself what it can't open.
  for (const folder of hidden) await run('icacls.exe', [folder, '/grant', `*${sid}:(RA,S)`], { windowsHide: true }).catch(() => undefined)
}

/** A line of a batch file that sets a variable. Outside quotes, some characters would start something else. */
export function setVariable(name: string, value: string): string {
  if (/[\r\n]/.test(value)) throw new Error(`The variable ${name} can't have a line break in it on Windows.`)
  let quoted = true
  const written = value.replace(/["%&|<>^]/g, (char) => {
    if (char === '"') quoted = !quoted
    return char === '%' ? '%%' : char === '"' || quoted ? char : `^${char}`
  })
  return `set "${name}=${written}"`
}

/** What a person types in cmd.exe, as a line of a batch file. There a single % would start a variable or a number. */
export const asBatchLine = (command: string): string => command.replace(/%[^%\s:="]+(?::[^%]*)?%|%/g, (part) => (part === '%' ? '%%' : part))

/** A command as the other account gets no input or variables from here, so they come from files. */
function withFiles(command: string, env: Record<string, string>, { text, folder }: { text: string; folder: string }): string {
  const variables = Object.entries(env)
  if (text === '' && variables.length === 0) return command
  const lines = [...variables.map(([name, value]) => setVariable(name, value)), asBatchLine(command)]
  // Windows would read other letters as those of an older alphabet
  const plain = lines.every((line) => /^[\x20-\x7e]*$/.test(line))
  const [batch, input] = ['run.cmd', 'input.txt'].map((name) => join(folder, name))
  writeFileSync(batch, ['@echo off', ...(plain ? [] : ['chcp 65001 >nul']), ...lines, ''].join('\r\n'))
  if (text === '') return `"${batch}"`
  writeFileSync(input, text)
  return `"${batch}" < "${input}"`
}

/** Whether one of these is the other, or in it. */
export function touches(a: string, b: string): boolean {
  const [one, other] = [a, b].map((path) => {
    let there = path
    while (!existsSync(there) && dirname(there) !== there) there = dirname(there)
    return `${(realpathSync.native(there) + path.slice(there.length)).toLowerCase()}${sep}`
  })
  return one.startsWith(other) || other.startsWith(one)
}

/** From a list of rights as Windows writes it: does it give anything to accounts in general? When it can't be read, yes. */
export const opensToOthers = (descriptor: string): boolean =>
  !/D:[A-Z]*\(/.test(descriptor) || /\((?:A|XA|OA);[^)]*;(?:WD|BU|AU|IU|LU|BG|AN|S-1-1-0|S-1-2-0|S-1-5-4|S-1-5-11|S-1-5-32-545|S-1-5-32-546)(?:;[^)]*)?\)/.test(descriptor)

/**
 * Windows goes through all that is beside a folder to lock it. For Shopfloor's
 * own folder that is everything the person has, twice for each command, while
 * other programs wait. The account of the commands can't open it anyway,
 * unless the limits or the rights of the folder say so.
 */
async function withoutHome(locked: string[], open: string[]): Promise<string[]> {
  const own = join(homedir(), '.shopfloor')
  if (!locked.includes(own) || open.some((path) => touches(path, own))) return locked
  const rights = await run('cacls.exe', [existsSync(own) ? own : homedir(), '/S'], { windowsHide: true }).then(({ stdout }) => stdout.replace(/\r?\n\s*/g, ''), () => '')
  return opensToOthers(rights) ? locked : locked.filter((path) => path !== own)
}

export const windows: SpaceSystem = {
  // The command runs as another account, which can't open the person's own folder in the first place
  hidden: [],
  programFolders: (env) => ownPrograms(env),
  readable: (read) => read,
  lock: withoutHome,
  settings: (helpers) => ({ windows: { srtWin: { path: program(helpers) } } }),
  problem: async () => {
    const { srt, srtWin } = await library()
    const { user, wfp } = await srt.checkWindowsSandboxStatusAsync({ srtWin })
    return user.provisioned && wfp.state === 'installed' ? null : 'Windows has to be set up once for isolated run spaces. Choose Set up this computer in the Isolated run space, or run: shopfloor tool isolated-run-space set-up'
  },
  start: ({ argv }) => ({ program: argv[0], args: argv.slice(1) }),
  ownHome: (command, env, input) => {
    // In the folder of its own account, where nobody else can delete it
    const own = `%TEMP%\\space-${randomBytes(6).toString('hex')}`
    const variables = [`set "HOME=${own}\\home"`, `set "USERPROFILE=${own}\\home"`, `set "TEMP=${own}\\tmp"`, `set "TMP=${own}\\tmp"`]
    return { command: [`mkdir "${own}\\home" "${own}\\tmp"`, ...variables, withFiles(command, env, input)].join('& '), tidy: `rmdir /s /q "${own}"` }
  },
  prepare: async ({ cwd, visible, writable, locked }) => {
    // A rule for a file that doesn't exist has no effect here, and this file holds the limits
    if (writable.some((folder) => folder === cwd) && !existsSync(join(cwd, 'shopfloor.yaml'))) throw new Error(`There is no shopfloor.yaml in ${cwd}. On Windows, a run space needs one, or a command could make it and choose its own limits.`)
    // For a path that is missing, the library makes an empty file. Shopfloor's own folder has to be a folder.
    for (const path of locked) if (basename(path) === '.shopfloor') mkdirSync(path, { recursive: true })
    const missing = locked.filter((path) => !existsSync(path))
    await showWay([...visible, ...writable])
    return () => {
      for (const path of missing) if (statSync(path, { throwIfNoEntry: false })?.size === 0) rmSync(path, { force: true })
    }
  },
  watch: async () => {
    const { follow, stop } = await startFollowing()
    return { attach: () => undefined, finish: async () => stop(), programAt: () => undefined, follow }
  },
  startProblem: () => null,
  gaps: [
    'Windows doesn’t say which files a command was refused, or which addresses it tried without the proxy. Both are blocked, but only refused requests through the proxy are recorded.',
    'A command can also read folders that every account on this computer can read, such as most folders outside your own user folder.'
  ]
}
