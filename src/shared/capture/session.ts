import { UNREADABLE, CaptureIndex } from './index-file'
import { PROTOCOLS } from './protocols'
import { rowOf, showPacket, type PacketRow, type ShownPacket } from './read-packet'
import { PROBLEM_BITS } from './tcp-notes'
import { repeatsIn, troublesOf } from './troubles'
import type { CaptureSummary, CaptureView, TalkRow, TimeMark, ViewSpec } from '../captures'
import type { Source } from './file'

// ---------------------------------------------------------------------------
// One open capture. The app keeps each in a thread of its own (worker.ts in src/main), and
// the `shopfloor` command uses it directly.
// ---------------------------------------------------------------------------

/** Work in steps, each of which says how far it is, from 0 to 1. */
export type Steps<T> = Generator<number, T>
export function finish<T>(steps: Steps<T>): T {
  for (;;) {
    const step = steps.next()
    if (step.done === true) return step.value
  }
}

export type ClosableSource = Source & { close: () => void }

/** Marks that fit beside each other on the timeline. */
const PLACES = 150
const MOST_LANES = 6
/** Going back to an earlier view is common, but each one can take megabytes. */
const KEPT_VIEWS = 4

export class CaptureSession {
  readonly index: CaptureIndex
  /** Conversations in the order of the list: those that failed first, then by size. */
  private order: number[] = []
  private readonly views = new Map<number, Uint32Array>()
  private nextView = 0

  constructor(private readonly source: ClosableSource, private readonly file: Pick<CaptureSummary, 'name' | 'path'>) {
    try {
      this.index = new CaptureIndex(source)
    } catch (err) {
      source.close()
      throw err
    }
  }

  *read(): Steps<CaptureSummary> {
    const { index } = this
    yield* index.read()
    const { talks, packets } = index
    const isSerious = talks.map((t) => troublesOf(t).some((p) => p.isSerious))
    this.order = talks.map((_, i) => i).sort((x, y) => Number(isSerious[y]) - Number(isSerious[x]) || talks[y].packets - talks[x].packets || x - y)
    return {
      ...this.file,
      format: index.file.format,
      bytes: this.source.size,
      packets: packets.size,
      seconds: this.latest() / 1e9,
      startedAt: index.base == null ? null : isoOf(index.base),
      cards: [...new Set(index.cards.flatMap((c) => c.name ?? []))],
      ...(index.file.problem != null ? { problem: index.file.problem } : {}),
      talks: talks.length,
      failed: isSerious.filter(Boolean).length,
      repeats: talks.reduce((sum, t) => sum + repeatsIn(t), 0)
    }
  }

  /** Packets can be out of order in the file. */
  private latest(): number {
    const { time, size } = this.index.packets
    let latest = 0
    for (let i = 0; i < size; i++) if (time[i] > latest) latest = time[i]
    return latest
  }

  talks(from: number, count: number): TalkRow[] {
    return this.order.slice(from, from + count).map((i) => this.talk(i))
  }
  talk(i: number): TalkRow {
    const { talks, names, packets } = this.index
    const t = talks[i]
    const side = (name: number, port: number): string => {
      const address = names[name] || 'Unknown'
      return t.kind === 'other' ? address : address.includes(':') ? `[${address}]:${port}` : `${address}:${port}`
    }
    return {
      talk: i,
      a: side(t.a, t.aPort),
      b: side(t.b, t.bPort),
      protocol: PROTOCOLS[t.protocol].name,
      packets: t.packets,
      bytes: t.bytes,
      from: packets.time[t.first] / 1e9,
      to: packets.time[t.last] / 1e9,
      troubles: troublesOf(t)
    }
  }

  *view(spec: ViewSpec): Steps<CaptureView> {
    const { packets } = this.index
    const found = new Uint32Array(packets.size)
    let count = 0
    for (let i = 0; i < packets.size; i++) {
      if (i % 200_000 === 199_999) yield i / packets.size
      if (spec.talk == null || packets.talk[i] === spec.talk) found[count++] = i
    }
    const rows = found.slice(0, count)
    const view = this.nextView++
    this.views.set(view, rows)
    for (const old of this.views.keys()) if (old <= view - KEPT_VIEWS) this.views.delete(old)
    return { view, count, ...this.timeline(rows) }
  }

  private timeline(rows: Uint32Array): Pick<CaptureView, 'from' | 'to' | 'lanes'> {
    if (rows.length === 0) return { from: 0, to: 0, lanes: [] }
    const { time, protocol, notes } = this.index.packets
    let [first, last] = [Infinity, 0]
    for (const i of rows) {
      first = Math.min(first, time[i])
      last = Math.max(last, time[i])
    }
    const span = last - first
    const lanes = new Map<string, { packets: number; marks: Map<number, TimeMark> }>()
    for (let row = 0; row < rows.length; row++) {
      const i = rows[row]
      const { name } = PROTOCOLS[protocol[i]]
      let lane = lanes.get(name)
      if (lane == null) lanes.set(name, (lane = { packets: 0, marks: new Map() }))
      lane.packets++
      const place = span === 0 ? 0 : Math.round(((time[i] - first) / span) * PLACES)
      const hasProblem = (notes[i] & (PROBLEM_BITS | UNREADABLE)) !== 0
      const mark = lane.marks.get(place)
      if (mark == null) lane.marks.set(place, { at: place / PLACES, packets: 1, hasProblem, row, no: i + 1 })
      else {
        mark.packets++
        mark.hasProblem ||= hasProblem
      }
    }
    return {
      from: first / 1e9,
      to: last / 1e9,
      lanes: [...lanes]
        .sort(([, x], [, y]) => y.packets - x.packets)
        .slice(0, MOST_LANES)
        .map(([name, lane]) => ({ protocol: name, packets: lane.packets, marks: [...lane.marks.values()] }))
    }
  }

  rows(view: number, from: number, count: number): PacketRow[] {
    const all = this.views.get(view)
    if (all == null) throw new Error('This list is gone. Open it again.')
    return [...all.subarray(from, from + Math.min(count, 1000))].map((i) => rowOf(this.index, i))
  }

  packet(no: number): ShownPacket {
    if (!Number.isInteger(no) || no < 1 || no > this.index.packets.size) throw new Error(`There is no packet ${no}.`)
    return showPacket(this.index, no - 1)
  }

  close(): void {
    this.source.close()
  }
}

export const isoOf = (nanoseconds: bigint): string | null => {
  const at = new Date(Number(nanoseconds / 1_000_000n))
  return Number.isNaN(at.getTime()) ? null : at.toISOString()
}
