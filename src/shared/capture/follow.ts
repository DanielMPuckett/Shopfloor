import { Bytes } from './bytes'
import type { CaptureIndex } from './index-file'
import { PROTOCOLS } from './protocols'
import { openPacket } from './read-packet'
import { isAfter } from './tcp-notes'
import { SYN } from './transport'

// ---------------------------------------------------------------------------
// What the two sides of a conversation said to each other, in order: without
// what was sent twice, and with a mark where something is missing.
// ---------------------------------------------------------------------------

export interface Said {
  /** 0 is the side that spoke first. */
  side: 0 | 1
  /** The packet that it starts in, counted from 1. */
  no: number
  /** Seconds since the start of the capture. */
  time: number
  /** How long nobody had said anything before it. */
  pause: number
  /** Null when it isn't text. */
  text: string | null
  bytes: Uint8Array
  /** Bytes before it that aren't in the capture. */
  missing?: number
}
export interface Followed {
  said: Said[]
  isEncrypted: boolean
  /** The rest is left out, because it is too long. */
  isCut: boolean
  sent: [number, number]
}

const MOST = 512 * 1024
const ENCRYPTED = ['tls', 'quic', 'ssh']

export function follow(index: CaptureIndex, n: number): Followed {
  const { packets } = index
  const talk = index.talks[n]
  interface Part { side: 0 | 1; no: number; time: number; bytes: Uint8Array; missing?: number }
  const parts: Part[] = []
  const sent: [number, number] = [0, 0]
  let isCut = false
  /** What comes next from each side, and what came before its turn. */
  const next: [number | null, number | null] = [null, null]
  const held: [Array<Part & { seq: number }>, Array<Part & { seq: number }>] = [[], []]
  const say = (part: Part): void => {
    sent[part.side] += part.bytes.length
    parts.push(part)
  }
  const inTurn = (part: Part & { seq: number }): void => {
    const known = ((next[part.side] ?? part.seq) - part.seq) | 0
    if (known >= part.bytes.length) return
    next[part.side] = (part.seq + part.bytes.length) >>> 0
    say({ ...part, bytes: part.bytes.subarray(known) })
  }
  const release = (side: 0 | 1): void => {
    for (;;) {
      const i = held[side].findIndex((h) => !isAfter(h.seq, next[side] ?? h.seq))
      if (i < 0) return
      inTurn(held[side].splice(i, 1)[0])
    }
  }
  /** The other side confirmed more than was recorded, so what is missing won't come. */
  const skipTo = (side: 0 | 1, ack: number): void => {
    for (;;) {
      const now = next[side]
      if (now == null || held[side].length === 0) return
      const first = held[side].reduce((a, b) => (isAfter(a.seq, b.seq) ? b : a))
      if (!isAfter(ack, first.seq)) return
      first.missing = (first.seq - now) >>> 0
      next[side] = first.seq
      release(side)
    }
  }
  for (let i = talk.first; i <= talk.last; i++) {
    if (packets.talk[i] !== n) continue
    if (sent[0] + sent[1] > MOST) {
      isCut = true
      break
    }
    const { d, sources } = openPacket(index, i)
    const side = packets.from[i] === talk.a && packets.fromPort[i] === talk.aPort ? 0 : 1
    const base = { side, no: i + 1, time: packets.time[i] / 1e9 } as const
    const bytes = d.payload != null ? sources[Math.min(sources.length - 1, index.wholes.has(i) ? 1 : 0)].part(d.payload.from, d.payload.to) : new Uint8Array(0)
    if (d.tcp == null) {
      if (bytes.length > 0) say({ ...base, bytes })
      continue
    }
    const { seq, ack, flags } = d.tcp
    const start = (seq + (flags & SYN ? 1 : 0)) >>> 0
    if (flags & SYN || next[side] == null) next[side] = start
    skipTo(side === 0 ? 1 : 0, ack)
    if (bytes.length === 0) continue
    if (isAfter(start, next[side] ?? start)) held[side].push({ ...base, bytes, seq: start })
    else {
      inTurn({ ...base, bytes, seq: start })
      release(side)
    }
  }
  if (!isCut) for (const side of [0, 1] as const) skipTo(side, ((next[side] ?? 0) + 0x7fffffff) >>> 0)

  // What one side says without a break is one message, as long as it is of one kind
  const said: Said[] = []
  let at = packets.time[talk.first] / 1e9
  let group: Part[] = []
  const close = (): void => {
    if (group.length === 0) return
    const [{ side, no, time, missing }] = group
    const bytes = new Uint8Array(group.reduce((sum, p) => sum + p.bytes.length, 0))
    let to = 0
    for (const p of group) {
      bytes.set(p.bytes, to)
      to += p.bytes.length
    }
    said.push({ side, no, time, pause: Math.max(0, time - at), text: textOf(bytes), bytes, ...(missing != null ? { missing } : {}) })
    at = group[group.length - 1].time
    group = []
  }
  for (const p of parts) {
    const last = group.at(-1)
    if (last != null && (last.side !== p.side || p.missing != null || talk.kind !== 'tcp' || p.time - last.time > 1)) close()
    group.push(p)
  }
  close()
  return { said, isEncrypted: ENCRYPTED.includes(PROTOCOLS[talk.protocol].id), isCut, sent }
}

const UTF8 = new TextDecoder('utf-8', { fatal: false })
/** Null when it isn't text. The start decides: a picture can follow the lines that say so. */
export function textOf(bytes: Uint8Array): string | null {
  const headEnd = new Bytes(bytes).ascii(0, Math.min(bytes.length, 16_384)).indexOf('\r\n\r\n')
  const looks = (part: Uint8Array): boolean => {
    if (part.length === 0) return true
    const text = UTF8.decode(part.subarray(0, 4096))
    const odd = [...text].filter((c) => c === '\ufffd' || (c < ' ' && !'\r\n\t'.includes(c))).length
    return odd <= text.length / 50
  }
  if (looks(bytes)) return UTF8.decode(bytes)
  if (headEnd > 0 && looks(bytes.subarray(0, headEnd))) return `${UTF8.decode(bytes.subarray(0, headEnd))}\r\n\r\n(${bytes.length - headEnd - 4} bytes that are not text)`
  return null
}
