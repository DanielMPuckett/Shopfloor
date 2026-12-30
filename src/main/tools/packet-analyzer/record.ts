import { spawn, type ChildProcess } from 'child_process'
import { randomUUID } from 'crypto'
import { createWriteStream, existsSync, rmSync, statSync, writeFileSync } from 'fs'
import { copyFile, mkdir, readFile, rename, rm } from 'fs/promises'
import { networkInterfaces, tmpdir } from 'os'
import { dirname, join } from 'path'
import { addressBits } from '../../../shared/capture/filter'
import { MOST_SECONDS, type NetworkCard, type RecordAsk, type RecordSetup } from '../../../shared/captures'
import { dataFolder } from '../../data-files'
import { ToolInputError } from '../input-error'
import { KEPT } from './files'
import { MAC_SCRIPT, windowsAsk, windowsScript } from './record-scripts'

// ---------------------------------------------------------------------------
// Records from a network card (ADR-026). Shopfloor itself never gets the right
// to: a small program that only records does, for one recording at a time.
// ---------------------------------------------------------------------------

/** A recording of this size helps nobody, and fills the disk. */
const MOST_BYTES = 1e9
const TCPDUMP = ['/usr/sbin/tcpdump', '/usr/bin/tcpdump', '/sbin/tcpdump']
const DUMPCAP = ['/usr/bin/dumpcap', '/usr/sbin/dumpcap', '/usr/local/bin/dumpcap']
const PKTMON = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'pktmon.exe')
const POWERSHELL = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const found = (places: readonly string[]): string | undefined => places.find((place) => existsSync(place))

/** How a program gets the right to record. The tests, where nobody can type a password, put another way in. */
export interface Rights {
  /** Linux: the program and its arguments. */
  linux: string[]
  /** macOS: what runs one line of shell. */
  mac: (line: string) => string[]
}
const ASK_PERSON: Rights = {
  linux: ['/usr/bin/pkexec'],
  mac: (line) => ['/usr/bin/osascript', '-e', 'on run argv', '-e', 'do shell script (item 1 of argv) with prompt "Shopfloor wants to record network traffic." with administrator privileges', '-e', 'end run', line]
}

export function networkCards(): NetworkCard[] {
  const cards = Object.entries(networkInterfaces()).flatMap(([id, addresses = []]): NetworkCard[] => {
    const address = (addresses.find((a) => a.family === 'IPv4') ?? addresses[0])?.address
    const isInternal = addresses.some((a) => a.internal)
    // Windows can't record what stays inside the computer
    return address == null || (isInternal && process.platform === 'win32') ? [] : [{ id, address, isInternal }]
  })
  // The first is the one that is offered: a card with an address of a network
  const rank = ({ address, isInternal }: NetworkCard): number => (isInternal ? 2 : addressBits(address)?.size === 32 && !address.startsWith('169.254.') ? 0 : 1)
  return cards.sort((a, b) => rank(a) - rank(b))
}

/** dumpcap, when this person may record with it. It lists the cards for anybody, so it is asked to open one. */
async function openDumpcap(card: string): Promise<string | null> {
  const dumpcap = found(DUMPCAP)
  if (dumpcap == null) return null
  return new Promise((resolve) => {
    const child = spawn(dumpcap, ['-L', '-i', card], { stdio: 'ignore' })
    child.on('error', () => resolve(null))
    child.on('close', (code) => resolve(code === 0 ? dumpcap : null))
  })
}

/** What can be recorded on this computer, or what has to be installed first. */
export async function recordSetup(rights = ASK_PERSON): Promise<RecordSetup> {
  const cards = networkCards()
  const no = (missing: string): RecordSetup => ({ cards, missing, asksPassword: false })
  if (cards.length === 0) return no('This computer has no network card that is switched on.')
  if (process.platform === 'win32') return existsSync(PKTMON) ? { cards, missing: null, asksPassword: true } : no('Recording needs Windows 10 version 2004 or newer, which has Packet Monitor.')
  if (process.platform === 'darwin') return found(TCPDUMP) != null ? { cards, missing: null, asksPassword: true } : no('tcpdump, which is a part of macOS, is missing on this computer.')
  if ((await openDumpcap(cards[0].id)) != null) return { cards, missing: null, asksPassword: false }
  if (found(TCPDUMP) == null) return no('Recording needs tcpdump. Install the package "tcpdump", for example with: sudo apt install tcpdump')
  if (isRoot()) return { cards, missing: null, asksPassword: false }
  return existsSync(rights.linux[0]) ? { cards, missing: null, asksPassword: true } : no('Recording needs pkexec, which asks for your password. Install the package "polkitd" or "polkit".')
}
const isRoot = (): boolean => process.getuid?.() === 0

export interface Recording {
  /** Stops it. What was recorded until then is kept. */
  signal: AbortSignal
  /** Called once it records: before that the person may still have to type a password. */
  onStart?: () => void
  rights?: Rights
}

/** Records into a file of the project's data folder. Returns its path, or null when it was stopped before it began. */
export async function record(project: string, ask: RecordAsk, recording: Recording): Promise<string | null> {
  const card = networkCards().find(({ id }) => id === ask.card)
  if (card == null) throw new ToolInputError(`This computer has no network card "${ask.card}" that is switched on. It has: ${networkCards().map(({ id }) => id).join(', ')}.`)
  if (!Number.isInteger(ask.seconds) || ask.seconds < 1 || ask.seconds > MOST_SECONDS) throw new ToolInputError(`A recording takes from 1 to ${MOST_SECONDS} seconds.`)
  if (ask.address != null && addressBits(ask.address) == null) throw new ToolInputError(`"${ask.address}" is not the address of a computer, such as 192.168.1.20.`)
  const { missing } = await recordSetup(recording.rights)
  if (missing != null) throw new ToolInputError(missing)

  const type = process.platform === 'win32' ? 'pcapng' : 'pcap'
  const day = new Date()
  const name = `Recorded ${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())} ${two(day.getHours())}.${two(day.getMinutes())}.${two(day.getSeconds())}`
  const to = join(dataFolder(project), KEPT, `${name}.${type}`)
  await mkdir(dirname(to), { recursive: true })
  // Only a whole recording gets a name that the list shows
  const part = `${to}.${randomUUID().slice(0, 8)}.part`
  writeFileSync(part, '', { flag: 'wx', mode: 0o600 })
  try {
    const ways = { win32: onWindows, darwin: onMac }
    const began = await (ways[process.platform as keyof typeof ways] ?? onLinux)(part, ask, recording)
    if (!began) return null
    await rename(part, to)
    return to
  } finally {
    await rm(part, { force: true })
  }
}
const two = (n: number): string => String(n).padStart(2, '0')

/** Waits for the end, and stops it when it is asked to, when the time is over, or when the file gets too large. */
async function untilEnd(child: ChildProcess, { signal, onStart }: Recording, about: { seconds: number; file: string; hasBegun: () => boolean; stop: () => void }): Promise<{ code: number | null; began: boolean }> {
  let began = false
  let end = 0
  let isStopped = false
  const look = setInterval(() => {
    if (!began && about.hasBegun()) {
      began = true
      end = Date.now() + about.seconds * 1000
      onStart?.()
    }
    if (isStopped) return
    if (signal.aborted || (began && (Date.now() > end || (statSync(about.file, { throwIfNoEntry: false })?.size ?? 0) > MOST_BYTES))) {
      isStopped = true
      if (began) about.stop()
      // Still waiting for a password
      else child.kill()
    }
  }, 100)
  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.on('error', reject)
      child.on('close', resolve)
    })
    return { code, began: began || about.hasBegun() }
  } finally {
    clearInterval(look)
  }
}

const NOT_ALLOWED = 'It was not allowed to record. Nothing was recorded.'
/** What a recorder said, without the lines that only say that it began. */
const reasonIn = (text: string): string => text.split('\n').map((line) => line.trim()).find((line) => line !== '' && !/^(Capturing on|File:)|listening on|^tcpdump: verbose/.test(line)) ?? ''

/**
 * dumpcap when this person may use it, or else tcpdump, which gives up its
 * rights as soon as the card is open. The recording comes through a pipe, so it
 * also ends when Shopfloor does.
 */
async function onLinux(file: string, { card, seconds, address }: RecordAsk, recording: Recording): Promise<boolean> {
  const dumpcap = await openDumpcap(card)
  const tcpdump = found(TCPDUMP) ?? 'tcpdump'
  const only = address != null ? `host ${address}` : ''
  const command = dumpcap != null
    ? [dumpcap, '-q', '-P', '-i', card, ...(only !== '' ? ['-f', only] : []), '-w', '-']
    : [...(isRoot() ? [] : (recording.rights ?? ASK_PERSON).linux), tcpdump, '-i', card, '-U', '-Z', userName(), '-w', '-', ...(only !== '' ? [only] : [])]
  const child = spawn(command[0], command.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] })
  let said = ''
  child.stderr.on('data', (text: Buffer) => (said += text.toString()))
  const out = createWriteStream(file, { flags: 'w' })
  const written = new Promise<void>((resolve, reject) => out.on('close', resolve).on('error', reject))
  child.stdout.pipe(out)
  const { code, began } = await untilEnd(child, recording, { seconds, file, hasBegun: () => /listening on|Capturing on/.test(said), stop: () => child.kill('SIGINT') })
  await written
  if (began && (code === 0 || code === null)) return true
  if (recording.signal.aborted && !began) return false
  // What pkexec answers when the person said no, or may not
  if (code === 126 || code === 127) throw new ToolInputError(NOT_ALLOWED)
  throw new ToolInputError(`Nothing could be recorded from ${card}. ${reasonIn(said)}`)
}
const userName = (): string => process.env['USER'] ?? process.env['LOGNAME'] ?? 'nobody'

/** Something in single quotes for a shell. */
const quoted = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`

/** A file that is there for as long as something may go on. The recorder has more rights than Shopfloor, which can't stop it by itself. */
function signalFile(): { path: string; remove: () => void } {
  const path = join(tmpdir(), `shopfloor-recording-${randomUUID()}`)
  writeFileSync(path, '', { flag: 'wx', mode: 0o600 })
  const remove = (): void => rmSync(path, { force: true })
  process.once('exit', remove)
  return {
    path,
    remove: () => {
      process.off('exit', remove)
      remove()
    }
  }
}

/** tcpdump is a part of macOS. Only it gets the rights: what it says is written to the file as this person. */
async function onMac(file: string, { card, seconds, address }: RecordAsk, recording: Recording): Promise<boolean> {
  const goes = signalFile()
  const log = `${file}.log`
  try {
    const line = ['/bin/bash', '-c', MAC_SCRIPT, 'shopfloor', card, String(process.getuid?.()), file, log, goes.path, String(seconds), address != null ? `host ${address}` : ''].map(quoted).join(' ')
    const [command, ...args] = (recording.rights ?? ASK_PERSON).mac(line)
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let said = ''
    child.stderr.on('data', (text: Buffer) => (said += text.toString()))
    const { code, began } = await untilEnd(child, recording, { seconds, file, hasBegun: () => (statSync(file).size > 0), stop: goes.remove })
    if (began) return true
    if (recording.signal.aborted) return false
    if (said.includes('-128')) throw new ToolInputError(NOT_ALLOWED)
    throw new ToolInputError(`Nothing could be recorded from ${card}. ${reasonIn(await readFile(log, 'utf8').catch(() => '')) || reasonIn(said) || `It ended with ${code}.`}`)
  } finally {
    goes.remove()
    await rm(log, { force: true })
  }
}

/** Packet Monitor is a part of Windows. It records into a folder that only administrators can change, and this person can read. */
async function onWindows(file: string, { card, seconds, address }: RecordAsk, recording: Recording): Promise<boolean> {
  const goes = signalFile()
  const needed = signalFile()
  const folder = join(process.env['ProgramData'] ?? 'C:\\ProgramData', `Shopfloor-${randomUUID()}`)
  const at = (name: string): string => join(folder, name)
  try {
    const script = windowsScript({ card, folder, seconds, address, goes: goes.path, needed: needed.path, person: await personId() })
    const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', windowsAsk(script)], { stdio: 'ignore', windowsHide: true })
    // It stays until the recording is copied, so its end is not what to wait for
    let isDone = false
    const copied = (async () => {
      while (!isDone && !existsSync(at('done')) && !existsSync(at('problem.txt'))) await new Promise((resolve) => setTimeout(resolve, 100))
      if (existsSync(at('done'))) await copyFile(at('recording.pcapng'), file)
        const problem = await readFile(at('problem.txt'), 'utf8').catch(() => null)
      needed.remove()
      return problem
    })()
    const { code, began } = await untilEnd(child, recording, { seconds, file: at('recording.etl'), hasBegun: () => existsSync(at('started')), stop: goes.remove }).finally(() => (isDone = true))
    const problem = await copied
    if (problem != null) throw new ToolInputError(`Nothing could be recorded from ${card}. ${problem.trim()}`)
    if (statSync(file).size > 0) return true
    if (recording.signal.aborted && !began) return false
    throw new ToolInputError(code === 3 ? NOT_ALLOWED : `Nothing could be recorded from ${card}.`)
  } finally {
    goes.remove()
    needed.remove()
  }
}

/** The number that Windows knows this person by, to let them read the recording. */
async function personId(): Promise<string> {
  const child = spawn(join(dirname(PKTMON), 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
  let said = ''
  child.stdout.on('data', (text: Buffer) => (said += text.toString()))
  await new Promise((resolve, reject) => child.on('close', resolve).on('error', reject))
  const id = /S-1-[\d-]+/.exec(said)?.[0]
  if (id == null) throw new Error('Windows did not say who is signed in.')
  return id
}
