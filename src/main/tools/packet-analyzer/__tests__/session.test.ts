import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { execFileSync } from 'child_process'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { exampleCapture } from '../../../../shared/capture/example'
import { finish, type CaptureSession } from '../../../../shared/capture/session'
import type { CaptureSummary } from '../../../../shared/captures'
import { itemProblem, type CaptureItem } from '../../../../shared/item-types'
import { captureAt, captureItem, listCaptures } from '../files'
import { openCaptureFile } from '../open-file'

let dir: string
let project: string
let file: string
beforeAll(() => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'captures-')))
  project = join(dir, 'app')
  mkdirSync(join(project, 'records'), { recursive: true })
  execFileSync('git', ['init', '-q', project])
  file = join(project, 'records', 'page.pcapng')
  writeFileSync(file, exampleCapture())
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

function open(path = file): { session: CaptureSession; summary: CaptureSummary } {
  const session = openCaptureFile(path)
  return { session, summary: finish(session.read()) }
}


describe('an open capture', () => {
  it('says what is in it, and lists the conversation that failed first', () => {
    const { session, summary } = open()
    expect(summary).toMatchObject({ name: 'page.pcapng', format: 'pcapng', failed: 3, repeats: 1 })
    expect(summary.problem).toBeUndefined()
    const talks = session.talks(0, 100)
    expect(talks).toHaveLength(summary.talks)
    expect(talks[0].troubles).toMatchObject([{ id: 'refused', isSerious: true }])
    expect(talks.reduce((sum, t) => sum + t.packets, 0)).toBe(summary.packets)
    session.close()
  })

  it('shows all packets, or those of one conversation', () => {
    const { session, summary } = open()
    const all = finish(session.view({}))
    expect(all.count).toBe(summary.packets)
    expect(session.rows(all.view, 0, 3).map((r) => r.no)).toEqual([1, 2, 3])
    const [talk] = session.talks(0, 1)
    const one = finish(session.view({ talk: talk.talk }))
    expect(one.count).toBe(talk.packets)
    expect(session.rows(one.view, 0, 100).every((r) => r.talk === talk.talk)).toBe(true)
    // Each mark leads to its first packet
    for (const { marks } of all.lanes) for (const mark of marks) expect(session.rows(all.view, mark.row, 1)[0].no).toBe(mark.no)
    expect(all.lanes.reduce((sum, l) => sum + l.packets, 0)).toBe(all.count)
    expect(() => session.packet(summary.packets + 1)).toThrow('There is no packet')
    session.close()
  })

  it('opens a file that is cut off, and says where', () => {
    const cut = join(dir, 'cut.pcapng')
    writeFileSync(cut, readFileSync(file).subarray(0, 2000))
    const { session, summary } = open(cut)
    expect(summary.packets).toBeGreaterThan(0)
    expect(summary.problem).toMatch(/^The file is cut off in packet \d+\. The \d+ before it are here\.$/)
    session.close()
  })

  it('says what is wrong with a file that is no capture', () => {
    for (const [content, reason] of [['', 'This file is empty.'], ['hello, this is a text', 'This is not a capture.']] as const) {
      const path = join(dir, 'no.pcap')
      writeFileSync(path, content)
      expect(() => openCaptureFile(path)).toThrow(reason)
    }
  })
})

describe('the captures of a project', () => {
  it('are listed, and only those inside it open', async () => {
    writeFileSync(join(dir, 'outside.pcap'), '')
    expect((await listCaptures(project)).map((c) => c.file)).toEqual([{ path: 'records/page.pcapng' }])
    expect(captureAt(project, { path: 'records/page.pcapng' })).toBe(file)
    expect(() => captureAt(project, { path: '../outside.pcap' })).toThrow('outside of the project')
    expect(() => captureAt(project, { path: 'gone.pcap' })).toThrow('no longer there')
  })

  it('become an item for other tools, and one from outside is copied first', async () => {
    const { session, summary } = open()
    session.close()
    const inside = await captureItem(project, summary)
    expect(itemProblem(inside)).toBeNull()
    expect((inside.value as CaptureItem).file).toMatchObject({ path: 'records/page.pcapng', in: 'project' })

    const other = join(dir, 'my page.pcapng')
    writeFileSync(other, readFileSync(file))
    const outside = await captureItem(project, { ...summary, path: other, name: 'my page.pcapng' })
    expect(itemProblem(outside)).toBeNull()
    const link = (outside.value as CaptureItem).file
    expect(link).toMatchObject({ in: 'data', path: expect.stringMatching(/^captures\/[0-9a-f]{8}-my-page\.pcapng$/) })
    expect(readFileSync(captureAt(project, link))).toEqual(readFileSync(other))
    expect((await listCaptures(project)).some((c) => c.file.in === 'data')).toBe(true)
  })
})
