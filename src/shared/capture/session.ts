import { UNREADABLE, CaptureIndex } from './index-file'
import { packetTest, readFilter } from './filter'
import { follow, type Followed } from './follow'
import { PROTOCOLS } from './protocols'
import { rowOf, showPacket, type PacketRow, type ShownPacket } from './read-packet'
import { PROBLEM_BITS } from './tcp-notes'
import { firstWith, repeatsIn, troublesOf, type Trouble } from './troubles'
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
/** Milliseconds. */
const MOMENT = 200

interface View {
  /** Numbers of packets, of which the first `count` are set. */
  rows: Uint32Array
  count: number
  /** The packet to go on with. */
  next: number
  talk?: number
  /** Null when every packet does. */
  fits: ((i: number) => boolean) | null
}

export class CaptureSession {
  readonly index: CaptureIndex
  /** Conversations in the order of the list: those that failed first, then by size. */
  private order: number[] = []
  private readonly views = new Map<number, View>()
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
      troubles: this.troubles(i)
    }
  }

  /** With the packet that shows each. */
  troubles(i: number): Trouble[] {
    return troublesOf(this.index.talks[i]).map((t) => {
      const no = t.bits != null ? firstWith(this.index, i, t.bits) : t.no
      return { id: t.id, isSerious: t.isSerious, text: t.text, about: t.about, ...(no != null ? { no } : {}) }
    })
  }

  view(spec: ViewSpec): CaptureView {
    const test = readFilter(spec.filter ?? '')
    const view = this.nextView++
    this.views.set(view, { rows: new Uint32Array(1024), count: 0, next: 0, talk: spec.talk, fits: test == null ? null : packetTest(this.index, test) })
    for (const old of this.views.keys()) if (old <= view - KEPT_VIEWS) this.views.delete(old)
    return this.more(view)
  }

  /** Goes on for a moment, so that other questions get their turn. */
  more(n: number): CaptureView {
    const view = this.viewOf(n)
    const { packets } = this.index
    const { fits, talk } = view
    const until = performance.now() + MOMENT
    for (; view.next < packets.size; view.next++) {
      const i = view.next
      if (i % 256 === 0 && performance.now() > until) break
      if ((talk != null && packets.talk[i] !== talk) || fits?.(i) === false) continue
      if (view.count === view.rows.length) {
        const more = new Uint32Array(view.rows.length * 2)
        more.set(view.rows)
        view.rows = more
      }
      view.rows[view.count++] = i
    }
    return { view: n, count: view.count, done: packets.size === 0 ? 1 : view.next / packets.size, ...this.timeline(view.rows.subarray(0, view.count)) }
  }
  private viewOf(n: number): View {
    const view = this.views.get(n)
    if (view == null) throw new Error('This list is gone. Open it again.')
    return view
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
    const { rows, count: all } = this.viewOf(view)
    return [...rows.subarray(from, Math.min(all, from + Math.min(count, 1000)))].map((i) => rowOf(this.index, i))
  }

  find(view: number, no: number): number | null {
    const { rows, count } = this.viewOf(view)
    let [from, to] = [0, count]
    while (from < to) {
      const middle = (from + to) >> 1
      if (rows[middle] < no - 1) from = middle + 1
      else to = middle
    }
    return from < count && rows[from] === no - 1 ? from : null
  }

  follow(talk: number): Followed {
    if (!(talk in this.index.talks)) throw new Error('There is no such conversation.')
    return follow(this.index, talk)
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
