import { appOf, findApp, numberOf, type App } from './protocols'
import { NotAMessage, type Framer, type TalkState } from './apps/frame'
import { looksLikeTls } from './apps/tls'
import { Bytes, joined } from './bytes'
import { dissect, type Dissection } from './decode'
import { openCapture, type CaptureCard, type CaptureFile, type Source } from './file'
import { byLinkType } from './link'
import { isAfter, newSide, noteBit, noteTcp, type TcpSide } from './tcp-notes'
import { ACK, FIN, RST, SYN } from './transport'

// ---------------------------------------------------------------------------
// Goes through a capture once, from start to end, and remembers of each packet
// where it is and the few things that lists and filters need. It also follows
// each conversation, because a message can be spread over many packets.
// ---------------------------------------------------------------------------

/** Bytes of a message that are in one packet. */
export interface Piece {
  /** Counted from 0. */
  packet: number
  /** Where they are in the file. */
  at: number
  length: number
}

export interface Talk {
  kind: 'tcp' | 'udp' | 'other'
  /** The side that spoke first. Numbers in `names`. */
  a: number
  b: number
  aPort: number
  bPort: number
  packets: number
  bytes: number
  first: number
  last: number
  /** The protocol on top, once it is known. A number in PROTOCOLS. */
  protocol: number
  /** How often each note was made, by its number in NOTES. */
  notes: Map<number, number>
  /** How a TCP connection began and ended. */
  opened?: 'asked' | 'agreed' | 'open' | 'refused'
  ended?: 'closed' | 'broken-off'
  /** The first round trip, in nanoseconds. */
  trip?: number
  /** The longest time that the side that spoke first waited for an answer, in nanoseconds, and the answer. */
  wait?: { time: number; packet: number }
  /** What TLS gave up for, and the packet that said so. */
  alert?: { reason: number; packet: number }
}

type Column = Float64Array | Uint32Array | Uint16Array | Uint8Array
/** Columns of numbers instead of an object for each packet: a million packets take 50 MB. */
class Columns {
  size = 0
  private room = 1024
  at = new Float64Array(this.room)
  length = new Uint32Array(this.room)
  full = new Uint32Array(this.room)
  /** Nanoseconds since the first packet. */
  time = new Float64Array(this.room)
  card = new Uint16Array(this.room)
  from = new Uint32Array(this.room)
  to = new Uint32Array(this.room)
  fromPort = new Uint16Array(this.room)
  toPort = new Uint16Array(this.room)
  protocol = new Uint8Array(this.room)
  talk = new Uint32Array(this.room)
  notes = new Uint32Array(this.room)
  /** The packet that completes the message that this one has a part of, plus 1. */
  endsIn = new Uint32Array(this.room)
  /** One of Content. */
  content = new Uint8Array(this.room)
  /** The lower eight flags of TCP, which many filters ask for. */
  flags = new Uint8Array(this.room)
  add(): number {
    if (this.size === this.room) {
      this.room *= 2
      const own = this as unknown as Record<string, Column>
      for (const name of ['at', 'length', 'full', 'time', 'card', 'from', 'to', 'fromPort', 'toPort', 'protocol', 'talk', 'notes', 'endsIn', 'content', 'flags']) {
        const old = own[name]
        own[name] = new (old.constructor as new (n: number) => Column)(this.room)
        own[name].set(old)
      }
    }
    return this.size++
  }
}

/** Set on the packets that can't be read to their end, beside the notes on TCP. */
export const UNREADABLE = 1 << 31
/** There is a packet inside the packet, so more than one pair of addresses. */
export const TUNNELED = 1 << 30

/** What the content of a TCP packet is. */
export const enum Content {
  /** Nothing, or bytes that no protocol was found for. */
  Raw = 0,
  /** Exactly one message. */
  Message = 1,
  /** A part of a message that another packet completes, or that never ended. */
  Part = 2,
  /** Something else: `messages` has it. */
  Listed = 3
}

/** One side of a TCP connection, as far as its messages go. */
interface Stream {
  next: number | null
  /** What came before its turn. */
  held: Array<{ seq: number; packet: number; at: number; bytes: Uint8Array }>
  heldBytes: number
  framer: Framer | null
  pieces: Piece[]
}
const newStream = (): Stream => ({ next: null, held: [], heldBytes: 0, framer: null, pieces: [] })
const MOST_HELD = 4 * 1024 * 1024

interface Live {
  talk: number
  app: App | null | undefined
  /** How many times nothing fitted. */
  tries: number
  state: TalkState
  sides: [TcpSide, TcpSide]
  streams: [Stream, Stream]
  /** When the first packet to open it was sent. */
  askedAt: number | null
  /** When the side that spoke first last said something that has no answer yet. */
  waitsSince: number | null
}

/** A few packets can look like another protocol before it is clear. */
const TRIES = 8
const MOST_SPLIT = 1024

export class CaptureIndex {
  readonly packets = new Columns()
  readonly names: string[] = ['']
  readonly talks: Talk[] = []
  /** The messages that a packet completes, when they are not simply its content. */
  readonly messages = new Map<number, Piece[][]>()
  /** Packets that were split on their way, by the piece that came last. */
  readonly wholes = new Map<number, Piece[]>()
  readonly file: CaptureFile
  /** The time of the first packet, in nanoseconds since 1970. */
  base: bigint | null = null

  private readonly numbers = new Map<string, number>([['', 0]])
  /** All bytes of the packet whose messages are being found. */
  private taken = { at: 0, length: 0 }
  private readonly live = new Map<string, Live>()
  private readonly split = new Map<string, { pieces: Array<Piece & { offset: number }>; end: number | null }>()
  /** Computers that asked for a file with TFTP get it from another port. */
  private readonly expected = new Map<string, App>()

  constructor(readonly source: Source) {
    this.file = openCapture(source)
  }
  get cards(): readonly CaptureCard[] {
    return this.file.cards
  }

  /** Reads all of it. Between steps of `every` packets it says how far it is, from 0 to 1. */
  *read(every = 50_000): Generator<number> {
    let chunk: Uint8Array = new Uint8Array(0)
    let chunkAt = 0
    let n = 0
    for (const p of this.file.packets()) {
      if (p.at < chunkAt || p.at + p.length > chunkAt + chunk.length) {
        chunkAt = p.at
        chunk = this.source.read(p.at, Math.max(p.length, 4 * 1024 * 1024))
      }
      const bytes = chunk.subarray(p.at - chunkAt, p.at - chunkAt + p.length)
      if (this.base == null && p.time != null) this.base = p.time
      const i = this.packets.add()
      const { packets } = this
      packets.at[i] = p.at
      packets.length[i] = p.length
      packets.full[i] = p.fullLength
      packets.time[i] = p.time == null || this.base == null ? (i > 0 ? packets.time[i - 1] : 0) : Number(p.time - this.base)
      packets.card[i] = p.card
      this.addPacket(i, bytes, p.at)
      if (++n % every === 0) yield p.at / this.source.size
    }
    for (const live of this.live.values()) for (const side of [0, 1] as const) this.finish(live, side, this.talks[live.talk].last)
    this.live.clear()
    this.split.clear()
  }

  private nameNumber(name: string): number {
    let number = this.numbers.get(name)
    if (number == null) {
      number = this.names.length
      this.names.push(name)
      this.numbers.set(name, number)
    }
    return number
  }

  /** The bytes of the packet without those at its end that only check it. */
  lengthOf(i: number): number {
    const check = this.cards[this.packets.card[i]]?.checkBytes ?? 0
    return this.packets.length[i] === this.packets.full[i] ? Math.max(0, this.packets.length[i] - check) : this.packets.length[i]
  }

  private addPacket(i: number, all: Uint8Array, fileAt: number): void {
    const { packets } = this
    const b = new Bytes(all.subarray(0, this.lengthOf(i)))
    let d = dissect(b, byLinkType(this.cards[packets.card[i]].linkType))
    /** Where the bytes of the innermost packet are in the file, or null when it was put together. */
    let bytes = b
    let place: number | null = fileAt
    if (d.piece != null) {
      const whole = this.addSplit(i, d, fileAt)
      if (whole != null) {
        bytes = new Bytes(joined(whole.map((p) => this.source.read(p.at, p.length))))
        const next = d.piece.next
        d = dissect(bytes, next, { ...d, piece: undefined }, 1)
        place = null
      }
    }
    if (d.problems.length > 0) packets.notes[i] |= UNREADABLE
    if (d.layers.filter((l) => l.protocol === 'ip' || l.protocol === 'ipv6').length > 1) packets.notes[i] |= TUNNELED
    packets.flags[i] = d.tcp != null ? d.tcp.flags & 0xff : 0
    packets.from[i] = this.nameNumber(d.from ?? '')
    packets.to[i] = this.nameNumber(d.to ?? '')
    packets.fromPort[i] = d.fromPort ?? 0
    packets.toPort[i] = d.toPort ?? 0
    packets.protocol[i] = numberOf(d.layers.at(-1)?.protocol ?? 'data')
    this.addToTalk(i, d, bytes, place)
  }

  /** Remembers a piece, and gives all of them once none is missing. */
  private addSplit(i: number, { piece }: Dissection, fileAt: number): Piece[] | null {
    if (piece == null) return null
    const known = this.split.get(piece.key) ?? { pieces: [], end: null }
    this.split.set(piece.key, known)
    if (this.split.size > MOST_SPLIT) this.split.delete(this.split.keys().next().value ?? '')
    const length = piece.to - piece.from
    if (known.pieces.length < MOST_SPLIT) known.pieces.push({ packet: i, at: fileAt + piece.from, length, offset: piece.offset })
    if (!piece.more) known.end = piece.offset + length
    if (known.end == null) return null
    const pieces = [...known.pieces].sort((x, y) => x.offset - y.offset)
    const whole: Piece[] = []
    let next = 0
    for (const p of pieces) {
      if (p.offset > next) return null
      const skip = next - p.offset
      if (p.length > skip) whole.push({ packet: p.packet, at: p.at + skip, length: p.length - skip })
      next = Math.max(next, p.offset + p.length)
    }
    if (next < known.end || next > 65535) return null
    this.split.delete(piece.key)
    this.wholes.set(i, whole)
    for (const p of whole) if (p.packet !== i) this.packets.endsIn[p.packet] = i + 1
    return whole
  }

  private addToTalk(i: number, d: Dissection, b: Bytes, place: number | null): void {
    const { packets } = this
    const [from, to] = [packets.from[i], packets.to[i]]
    const [fromPort, toPort] = [packets.fromPort[i], packets.toPort[i]]
    const kind = d.kind ?? 'other'
    const isFirst = from < to || (from === to && fromPort <= toPort)
    const key = isFirst ? `${kind} ${from}:${fromPort} ${to}:${toPort}` : `${kind} ${to}:${toPort} ${from}:${fromPort}`
    let live = this.live.get(key)
    if (live != null && d.tcp != null && (d.tcp.flags & (SYN | ACK)) === SYN) {
      const { start } = live.sides[this.sideOf(live, from, fromPort)]
      if (start != null && start !== d.tcp.seq) {
        // The same ports again, for a new connection
        for (const side of [0, 1] as const) this.finish(live, side, this.talks[live.talk].last)
        live = undefined
        packets.notes[i] |= noteBit('ports-again')
      }
    }
    if (live == null) {
      this.talks.push({ kind, a: from, b: to, aPort: fromPort, bPort: toPort, packets: 0, bytes: 0, first: i, last: i, protocol: packets.protocol[i], notes: new Map() })
      live = { talk: this.talks.length - 1, app: undefined, tries: 0, state: { asked: [] }, sides: [newSide(), newSide()], streams: [newStream(), newStream()], askedAt: null, waitsSince: null }
      this.live.set(key, live)
    }
    const talk = this.talks[live.talk]
    talk.packets++
    talk.bytes += packets.full[i]
    talk.last = i
    packets.talk[i] = live.talk
    const side = this.sideOf(live, from, fromPort)
    if ((d.payload?.full ?? 0) > 0) {
      const time = packets.time[i]
      if (side === 0) live.waitsSince = time
      else if (live.waitsSince != null) {
        if (time - live.waitsSince > (talk.wait?.time ?? 0)) talk.wait = { time: time - live.waitsSince, packet: i }
        live.waitsSince = null
      }
    }
    if (d.tcp != null) this.addTcp(i, d, b, place, live, side)
    else if (d.kind === 'udp' && d.payload != null && d.payload.to > d.payload.from) this.addUdp(i, d, b, live)
    if (talk.kind === 'other') talk.protocol = packets.protocol[i]
    for (let n = 0, left = packets.notes[i] & ~(UNREADABLE | TUNNELED); left !== 0; n++, left >>>= 1) if (left & 1) talk.notes.set(n, (talk.notes.get(n) ?? 0) + 1)
  }

  private sideOf(live: Live, from: number, fromPort: number): 0 | 1 {
    const talk = this.talks[live.talk]
    return talk.a === from && talk.aPort === fromPort ? 0 : 1
  }

  private addUdp(i: number, d: Dissection, b: Bytes, live: Live): void {
    const { payload } = d
    if (payload == null) return
    const { packets } = this
    if (live.app === undefined) {
      const app = this.expected.get(`${packets.to[i]}:${packets.toPort[i]}`) ?? findApp('udp', [packets.fromPort[i], packets.toPort[i]], b, payload.from, payload.to)
      if (app == null) {
        if (++live.tries >= TRIES) live.app = null
        return
      }
      live.app = app
      if (app.id === 'tftp' && packets.toPort[i] === 69) this.expected.set(`${packets.from[i]}:${packets.fromPort[i]}`, app)
    }
    if (live.app == null) return
    packets.protocol[i] = numberOf(live.app.id)
    this.talks[live.talk].protocol = packets.protocol[i]
  }

  private addTcp(i: number, d: Dissection, b: Bytes, place: number | null, live: Live, side: 0 | 1): void {
    const { tcp, payload } = d
    if (tcp == null) return
    const { packets } = this
    const talk = this.talks[live.talk]
    const time = packets.time[i]
    const full = payload?.full ?? 0
    const own = live.streams[side]
    const end = (tcp.seq + full) >>> 0
    const isKnown = (own.next != null && !isAfter(end, own.next)) || own.held.some((h) => !isAfter(h.seq, tcp.seq) && !isAfter(end, (h.seq + h.bytes.length) >>> 0))
    packets.notes[i] |= noteTcp(tcp, full, time, live.sides[side], live.sides[1 - side], talk.trip ?? null, isKnown)

    const { flags } = tcp
    if (flags & SYN) {
      if (!(flags & ACK)) {
        talk.opened ??= 'asked'
        live.askedAt ??= time
      } else if (talk.opened == null || talk.opened === 'asked') talk.opened = 'agreed'
    } else if (flags & RST) {
      if (talk.opened === 'asked') talk.opened = 'refused'
      else talk.ended ??= 'broken-off'
    } else if (talk.opened === 'agreed' && flags & ACK) {
      talk.opened = 'open'
      if (live.askedAt != null) talk.trip = time - live.askedAt
    } else if (talk.opened === 'asked') talk.opened = 'open' // It goes on, so the answer was only not recorded
    if (flags & FIN) talk.ended ??= 'closed'

    const stream = live.streams[side]
    if (flags & SYN) stream.next = (tcp.seq + 1) >>> 0
    if (payload != null && payload.to > payload.from && !(flags & RST)) {
      const bytes = b.part(payload.from, payload.to)
      if (place == null) {
        // Its bytes are in several places of the file, so only messages inside it are looked for
        const app = findApp('tcp', [packets.fromPort[i], packets.toPort[i]], b, payload.from, payload.to)
        if (app != null) packets.protocol[i] = numberOf(app.id)
        return
      }
      const seq = (tcp.seq + (flags & SYN ? 1 : 0)) >>> 0
      packets.content[i] = Content.Part
      this.arrive(live, side, seq, i, place + payload.from, bytes)
      // Bytes that were lost when it was recorded leave a hole
      if (payload.full > bytes.length && stream.next != null) {
        this.loseTrack(stream)
        stream.next = (seq + payload.full) >>> 0
      }
    }
    if (flags & (FIN | RST)) {
      this.finish(live, side, i)
      if (flags & RST) this.finish(live, side === 0 ? 1 : 0, i)
    }
  }

  private loseTrack(stream: Stream): void {
    stream.framer = null
    stream.pieces = []
  }

  /** Puts what one side sent in order. */
  private arrive(live: Live, side: 0 | 1, seq: number, packet: number, at: number, bytes: Uint8Array): void {
    const stream = live.streams[side]
    stream.next ??= seq
    if (isAfter(seq, stream.next)) {
      stream.held.push({ seq, packet, at, bytes: bytes.slice() })
      stream.heldBytes += bytes.length
      if (stream.heldBytes > MOST_HELD) this.skipHole(live, side, packet)
      return
    }
    this.take(live, side, seq, packet, at, bytes)
    this.takeHeld(live, side, packet)
  }
  private takeHeld(live: Live, side: 0 | 1, by: number): void {
    const stream = live.streams[side]
    for (;;) {
      const i = stream.held.findIndex((h) => stream.next != null && !isAfter(h.seq, stream.next))
      if (i < 0) return
      const [held] = stream.held.splice(i, 1)
      stream.heldBytes -= held.bytes.length
      this.take(live, side, held.seq, held.packet, held.at, held.bytes, by)
    }
  }
  /** What is missing won't come any more. */
  private skipHole(live: Live, side: 0 | 1, by: number): void {
    const stream = live.streams[side]
    while (stream.held.length > 0) {
      this.loseTrack(stream)
      stream.next = stream.held.reduce((first, h) => (isAfter(first, h.seq) ? h.seq : first), stream.held[0].seq)
      this.takeHeld(live, side, by)
    }
  }
  private take(live: Live, side: 0 | 1, seq: number, packet: number, at: number, bytes: Uint8Array, by = packet): void {
    const stream = live.streams[side]
    const known = ((stream.next ?? seq) - seq) | 0
    if (known >= bytes.length) return
    stream.next = (seq + bytes.length) >>> 0
    this.taken = { at, length: bytes.length }
    this.deliver(live, side, packet, at + known, bytes.subarray(known), by)
  }

  /** Finds the messages in the next bytes of one side. `by` is the packet that came last, and so completes them. */
  private deliver(live: Live, side: 0 | 1, packet: number, at: number, bytes: Uint8Array, by: number): void {
    const talk = this.talks[live.talk]
    const stream = live.streams[side]
    for (let from = 0; from < bytes.length; ) {
      const rest = bytes.subarray(from)
      if (live.app === undefined || (live.app?.framer == null && looksLikeTls(new Bytes(rest), 0, rest.length))) {
        const app: App | undefined = live.app != null ? appOf('tls') : findApp('tcp', [talk.aPort, talk.bPort], new Bytes(rest), 0, rest.length)
        if (app == null) {
          if (++live.tries >= TRIES) live.app = null
          return this.asRaw(packet)
        }
        live.app = app
      }
      const { app } = live
      if (app == null) return this.asRaw(packet)
      talk.protocol = numberOf(app.id)
      if (app.framer == null) {
        this.complete(by, [{ packet, at: at + from, length: rest.length }], app)
        return
      }
      try {
        stream.framer ??= app.framer(live.state)
        const length = stream.framer.feed(rest)
        stream.pieces.push({ packet, at: at + from, length: length ?? rest.length })
        if (length == null) return
        this.complete(by, stream.pieces, app)
        this.loseTrack(stream)
        // An alert that isn't encrypted has exactly two bytes. 0 is the usual goodbye
        if (app.id === 'tls' && rest[0] === 21 && rest[3] === 0 && rest[4] === 2 && length === 7 && rest[6] !== 0) talk.alert ??= { reason: rest[6], packet: by }
        from += length
        if (length === 0 && stream.pieces.length === 0 && rest.length > 0 && live.state.changedTo == null) {
          // A message without a length of its own that ended before these bytes
          if (++live.tries > 1000) return this.asRaw(packet)
        }
        if (live.state.changedTo != null) {
          live.app = live.state.changedTo === 'websocket' ? appOf('websocket') : undefined
          live.state.changedTo = undefined
          for (const s of live.streams) this.loseTrack(s)
        }
      } catch (err) {
        if (!(err instanceof NotAMessage)) throw err
        this.loseTrack(stream)
        return this.asRaw(packet)
      }
    }
  }

  private complete(packet: number, all: Piece[], app: App): void {
    const { packets, messages, taken } = this
    const pieces = all.filter((p) => p.length > 0)
    packets.protocol[packet] = numberOf(app.id)
    if (packets.content[packet] !== Content.Listed && pieces.length === 1 && pieces[0].packet === packet && pieces[0].at === taken.at && pieces[0].length === taken.length) {
      packets.content[packet] = Content.Message
      return
    }
    packets.content[packet] = Content.Listed
    messages.set(packet, [...(messages.get(packet) ?? []), pieces])
    for (const p of pieces) if (p.packet !== packet) packets.endsIn[p.packet] = packet + 1
  }
  /** Shown as bytes, unless there was a message in it too. */
  private asRaw(packet: number): void {
    if (this.packets.content[packet] === Content.Part) this.packets.content[packet] = Content.Raw
  }

  /** A side stops. What it said until then was all. */
  private finish(live: Live, side: 0 | 1, packet: number): void {
    this.skipHole(live, side, packet)
    const stream = live.streams[side]
    if (stream.pieces.length > 0 && live.app?.id === 'http' && stream.pieces.some((p) => p.length > 0)) {
      this.complete(packet, stream.pieces, live.app)
    }
    this.loseTrack(stream)
  }
}
