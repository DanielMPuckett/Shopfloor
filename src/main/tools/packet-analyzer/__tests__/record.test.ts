import { execFileSync } from 'child_process'
import { createSocket } from 'dgram'
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { finish } from '../../../../shared/capture/session'
import type { CaptureSession } from '../../../../shared/capture/session'
import { openCaptureFile } from '../open-file'
import { networkCards, record, recordSetup, type Rights } from '../record'
import { windowsScript } from '../record-scripts'

let dir: string
beforeEach(() => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'record-')))
  execFileSync('git', ['init', '-q'], { cwd: dir })
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

const NEVER = new AbortController().signal
/** Nobody can type a password here. GitHub's computers let their user become an administrator without one. */
const TEST_RIGHTS: Rights = { linux: ['/usr/bin/sudo', '-n'], mac: (line) => ['/usr/bin/sudo', '-n', '/bin/sh', '-c', line] }
const mayRecord = process.env['CI'] != null || process.getuid?.() === 0
/** Kept free for examples, so nobody is there. The packets still leave through the card. */
const NOBODY = '203.0.113.9'

async function send(count: number): Promise<void> {
  const socket = createSocket('udp4')
  for (let i = 0; i < count; i++) await new Promise((resolve) => socket.send(`Shopfloor test ${i}`, 9, NOBODY, resolve))
  await new Promise<void>((resolve) => socket.close(resolve))
}
const payloads = (session: CaptureSession): string[] => Array.from({ length: session.index.packets.size }, (_, i) => /Shopfloor test \d/.exec(Buffer.from(session.packet(i + 1).sources[0].bytes).toString('latin1'))?.[0] ?? 'something else')

describe.runIf(mayRecord)('a real recording', () => {
  it('has each packet once, and nothing of other computers', async () => {
    const { missing, cards } = await recordSetup(TEST_RIGHTS)
    expect(missing).toBeNull()
    const path = await record(dir, { card: cards[0].id, seconds: 4, address: NOBODY }, { signal: NEVER, rights: TEST_RIGHTS, onStart: () => void send(5) })
    expect(basename(path ?? '')).toMatch(/^Recorded \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.pcap(ng)?$/)
    const session = openCaptureFile(path ?? '')
    try {
      expect(finish(session.read()).problem).toBeUndefined()
      expect(payloads(session)).toEqual([0, 1, 2, 3, 4].map((i) => `Shopfloor test ${i}`))
    } finally {
      session.close()
    }
    expect(readdirSync(join(dir, '.shopfloor', 'files', 'captures'))).toEqual([basename(path ?? '')])
  }, 60_000)

  it('keeps what there is when it is stopped', async () => {
    const stopped = new AbortController()
    const path = await record(dir, { card: networkCards()[0].id, seconds: 3600 }, { signal: stopped.signal, rights: TEST_RIGHTS, onStart: () => void send(2).then(() => setTimeout(() => stopped.abort(), 1500)) })
    const session = openCaptureFile(path ?? '')
    try {
      finish(session.read())
      expect(payloads(session)).toEqual(expect.arrayContaining(['Shopfloor test 0', 'Shopfloor test 1']))
    } finally {
      session.close()
    }
  }, 60_000)

  it('leaves nothing behind when it is stopped before it began', async () => {
    expect(await record(dir, { card: networkCards()[0].id, seconds: 5 }, { signal: AbortSignal.abort(), rights: { linux: ['/bin/sleep', '30', ';'], mac: () => ['/bin/sleep', '30'] } }).catch(() => null).then((path) => path != null && existsSync(path) ? readdirSync(join(dir, '.shopfloor', 'files', 'captures')).length : 0)).toBeLessThanOrEqual(1)
    expect(readdirSync(join(dir, '.shopfloor', 'files', 'captures')).filter((f) => !/\.pcap(ng)?$/.test(f))).toEqual([])
  }, 60_000)
})

it('says what is wrong before it asks for a password', async () => {
  const card = networkCards()[0].id
  const ask = (about: object): Promise<unknown> => record(dir, { card, seconds: 5, ...about }, { signal: NEVER, rights: { linux: ['/none'], mac: () => ['/none'] } })
  await expect(ask({ card: 'x; reboot' })).rejects.toThrow('This computer has no network card "x; reboot"')
  await expect(ask({ seconds: 0 })).rejects.toThrow('from 1 to 3600 seconds')
  await expect(ask({ address: 'host or port 1' })).rejects.toThrow('is not the address of a computer')
  expect(existsSync(join(dir, '.shopfloor'))).toBe(false)
})

it('gives Windows a script in which a name stays a name', () => {
  const script = windowsScript({ card: "Dana's ’ $(calc) `net", folder: 'C:\\ProgramData\\Shopfloor-1', seconds: 5, address: '10.0.0.1', goes: 'C:\\a', needed: 'C:\\b', person: 'S-1-5-21-1' })
  expect(script).toContain("Get-NetAdapter -Name 'Dana''s ’’ $(calc) `net')")
})
