import { describe, expect, it } from 'vitest'
import { CaptureError, openCapture, type PacketPlace } from '../file'
import { pcap, pcapng } from '../write'
import { sourceOf } from '../testing'

const TIME = 1_767_081_600_123_456_789n
const PACKETS = [
  { bytes: new Uint8Array([1, 2, 3]), time: TIME },
  { bytes: new Uint8Array([4, 5, 6, 7]), time: TIME + 1_000_000n, fullLength: 900, comment: 'Look here' }
]
function read(bytes: Uint8Array): { packets: PacketPlace[]; content: number[][]; problem?: string } {
  const file = openCapture(sourceOf(bytes))
  const packets = [...file.packets()]
  return { packets, content: packets.map((p) => [...bytes.subarray(p.at, p.at + p.length)]), ...(file.problem != null ? { problem: file.problem } : {}) }
}

describe('a saved capture', () => {
  it.each([
    ['pcapng', pcapng(PACKETS), TIME],
    ['pcap', pcap(PACKETS), TIME - 789n],
    ['pcap with nanoseconds', pcap(PACKETS, { isNano: true }), TIME],
    ['pcap from a computer with the other byte order', pcap(PACKETS, { isBigEndian: true }), TIME - 789n]
  ])('opens as %s', (_, bytes, time) => {
    const { packets, content, problem } = read(bytes)
    expect(problem).toBeUndefined()
    expect(content).toEqual([[1, 2, 3], [4, 5, 6, 7]])
    expect(packets.map((p) => [p.time, p.fullLength])).toEqual([[time, 3], [time + 1_000_000n, 900]])
  })
  it('says what is wrong when it isn’t one', () => {
    expect(() => openCapture(sourceOf(new Uint8Array(0)))).toThrow('This file is empty.')
    expect(() => openCapture(sourceOf(new TextEncoder().encode('Just some text, long enough')))).toThrow(CaptureError)
    expect(() => openCapture(sourceOf(new Uint8Array([0x1f, 0x8b, 8, 0])))).toThrow('compressed')
    expect(() => openCapture(sourceOf(pcap([]).subarray(0, 20)))).toThrow('cut off before its first packet')
  })
  it('gives what was read before the place where it is cut off or damaged', () => {
    for (const all of [pcap(PACKETS), pcapng(PACKETS)]) {
      const cut = read(all.subarray(0, all.length - 2))
      expect(cut.content).toEqual([[1, 2, 3]])
      expect(cut.problem).toBe('The file is cut off in packet 2. The 1 before it are here.')
    }
    const damaged = pcap(PACKETS)
    damaged.set([255, 255, 255, 127], 24 + 16 + 3 + 8)
    expect(read(damaged)).toMatchObject({ content: [[1, 2, 3]], problem: 'The file is damaged after packet 1, so what follows can’t be read.'.replace('’', "'") })
  })
})
