import { execFileSync } from 'child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { exampleCapture, examplePackets } from '../../../../shared/capture/example'
import { pcapng } from '../../../../shared/capture/write'
import { itemProblem } from '../../../../shared/item-types'
import type { PortItem } from '../../../../shared/pipeline-types'
import type { ToolActionOutcome } from '../../../../shared/tools'
import { analyze } from '../analyze'

let dir: string
beforeEach(() => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'analyze-')))
  execFileSync('git', ['init', '-q'], { cwd: dir })
  writeFileSync(join(dir, 'garden.pcapng'), exampleCapture())
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))
const run = async (options = {}, items: PortItem[] = []): Promise<ToolActionOutcome> => analyze({ items, tasks: [], options, cwd: dir })

it('fails on a failed connection and a repeat, and hands on what shows them', async () => {
  const { passed, summary, measures = [], items = [] } = await run()
  expect({ passed, summary }).toEqual({ passed: false, summary: '3 connections that failed, 1 packet sent again in garden.pcapng' })
  expect(measures.filter((m) => m.ok === false).map((m) => m.name)).toEqual(['Connections that failed', 'Packets sent again', ...[51002, 51003, 51004].map((port) => `192.168.1.20:${port} to 198.51.100.7:80`)])
  expect(items.map((i) => i.type)).toEqual(['capture', 'evidence', 'evidence', 'evidence', 'dataset'])
  expect(items.map(itemProblem)).toEqual(items.map(() => null))
  expect((items[1].value as { note: string }).note).toContain('Refused (packet 40). The other side is there')
})

it('fails on an address that nobody expected', async () => {
  const { summary, measures = [] } = await run({ expect: '192.168.1.0/24, 192.0.2.80', repeats: 1 })
  expect(summary).toBe('1 unexpected address, 3 connections that failed in garden.pcapng')
  expect(measures).toContainEqual({ name: '198.51.100.7', value: 'Not expected, 6 packets from packet 39 on', ok: false })
  // A computer from another tool is expected too
  expect((await run({ expect: '192.168.1.0/24, 192.0.2.80' }, [{ type: 'host', value: { name: 'Shop', kind: 'computer', address: '198.51.100.7' } }])).summary).not.toContain('unexpected')
})

it('passes when nothing went wrong, and looks at what it received', async () => {
  writeFileSync(join(dir, 'good.pcapng'), pcapng(examplePackets().slice(0, 16)))
  const { passed, summary } = await run({ expect: '192.168.1.0/24 192.0.2.80' }, [{ type: 'capture', value: { name: 'Good', kind: 'network', file: { path: 'good.pcapng' } } }])
  expect({ passed, summary }).toEqual({ passed: true, summary: 'Nothing went wrong in good.pcapng' })
})

it('fails on a file that is cut off, because what follows is unknown', async () => {
  writeFileSync(join(dir, 'cut.pcapng'), readFileSync(join(dir, 'garden.pcapng')).subarray(0, 900))
  expect((await run({ file: 'cut.pcapng' })).summary).toBe('1 damaged file in cut.pcapng')
})

it('says why it can’t look', async () => {
  await expect(run({ file: 'none.pcap' })).rejects.toThrow('no longer there')
  await expect(run({ file: '../x.pcap' })).rejects.toThrow('outside of the project')
  await expect(run({ expect: 'my router' })).rejects.toThrow('"my" is not an address')
  writeFileSync(join(dir, 'text.pcap'), 'some text')
  await expect(run({ file: 'text.pcap' })).rejects.toThrow('text.pcap can\'t be read. This is not a capture.')
  rmSync(join(dir, 'garden.pcapng'))
  rmSync(join(dir, 'text.pcap'))
  await expect(run()).rejects.toThrow('There is no capture')
})
