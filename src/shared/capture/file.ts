import { Bytes, CutOffError } from './bytes'

// ---------------------------------------------------------------------------
// Reads the two formats that captures are saved in: pcap, and pcapng (the
// drafts draft-ietf-opsawg-pcap and draft-ietf-opsawg-pcapng). It says where each packet is
// in the file and leaves the packets themselves there.
// ---------------------------------------------------------------------------

/** Where the file's bytes come from. */
export interface Source {
  size: number
  /** Fewer bytes than asked for only at the end. */
  read: (at: number, length: number) => Uint8Array
}

/** What the packets were recorded from. */
export interface CaptureCard {
  /** What a packet starts with: 1 is Ethernet. The numbers are those of tcpdump.org/linktypes.html. */
  linkType: number
  name?: string
  /** Bytes at the end of each packet that only check it. */
  checkBytes?: number
  /** Packets the computer was too busy to record. */
  dropped?: number
}

export interface PacketPlace {
  /** Where its bytes start in the file. */
  at: number
  length: number
  /** How long it was on the network. It can be cut when it is recorded. */
  fullLength: number
  /** Nanoseconds since 1970, or nothing when the file doesn't tell. */
  time: bigint | null
  card: number
}

/** A file that isn't a capture at all, with a sentence for the person. */
export class CaptureError extends Error {}

/** Far more than any network allows. A larger number means that the file is damaged. */
const LONGEST = 16 * 1024 * 1024
const CHUNK = 4 * 1024 * 1024

/** Reads ahead, so that a small read is not a call to the disk. */
class Reader {
  private chunk = new Bytes(new Uint8Array(0))
  private from = 0
  constructor(private readonly source: Source) {}
  get size(): number {
    return this.source.size
  }
  /** Its bytes, starting at the place in the result. */
  at(at: number, length: number): { bytes: Bytes; at: number } {
    if (at + length > this.size) throw new CutOffError()
    if (at < this.from || at + length > this.from + this.chunk.size) {
      this.chunk = new Bytes(this.source.read(at, Math.max(length, CHUNK)))
      this.from = at
      if (this.chunk.size < length) throw new CutOffError()
    }
    return { bytes: this.chunk, at: at - this.from }
  }
}

export interface CaptureFile {
  format: 'pcap' | 'pcapng'
  /** Grows while the packets are read: pcapng can name another card halfway. */
  cards: CaptureCard[]
  /** Set at the end when the file is cut off or damaged. Everything before that was read. */
  problem?: string
  packets: () => Generator<PacketPlace>
}

export function openCapture(source: Source): CaptureFile {
  const reader = new Reader(source)
  if (source.size === 0) throw new CaptureError('This file is empty.')
  const start = new Bytes(source.read(0, 24))
  const magic = start.has(0, 4) ? start.u32(0) : 0
  if (magic === 0x0a0d0d0a) return openPcapng(reader)
  for (const little of [true, false]) {
    const own = start.has(0, 4) ? start.u32(0, little) : 0
    if (own === 0xa1b2c3d4 || own === 0xa1b23c4d) return openPcap(reader, start, little, own === 0xa1b23c4d)
  }
  if (magic >>> 16 === 0x1f8b) throw new CaptureError('This file is compressed. Unpack it first, and open what is in it.')
  throw new CaptureError('This is not a capture. Shopfloor opens files in the formats pcap and pcapng, which Wireshark and tcpdump save.')
}

function openPcap(reader: Reader, start: Bytes, little: boolean, isNano: boolean): CaptureFile {
  if (!start.has(0, 24)) throw new CaptureError('This capture is cut off before its first packet.')
  const link = start.u32(20, little)
  // The high bits can say that each packet ends with bytes that check it
  const card: CaptureCard = { linkType: link & 0xffff, ...((link >>> 26) & 1 ? { checkBytes: (link >>> 28) * 2 } : {}) }
  const file: CaptureFile = {
    format: 'pcap',
    cards: [card],
    *packets() {
      let at = 24
      for (let n = 1; at < reader.size; n++) {
        if (at + 16 > reader.size) return void (file.problem = cutOff(n))
        const head = reader.at(at, 16)
        const [seconds, part, length, fullLength] = [0, 4, 8, 12].map((i) => head.bytes.u32(head.at + i, little))
        if (length > LONGEST) return void (file.problem = damaged(n))
        const time = BigInt(seconds) * 1_000_000_000n + BigInt(isNano ? part : part * 1000)
        if (at + 16 + length > reader.size) {
          file.problem = cutOff(n)
          return
        }
        yield { at: at + 16, length, fullLength: Math.max(length, fullLength), time, card: 0 }
        at += 16 + length
      }
    }
  }
  return file
}

const cutOff = (n: number): string => (n === 1 ? 'The file is cut off in its first packet.' : `The file is cut off in packet ${n}. The ${n - 1} before it are here.`)
const damaged = (n: number): string => (n === 1 ? 'The file is damaged from its first packet on.' : `The file is damaged after packet ${n - 1}, so what follows can't be read.`)

const enum Block {
  Section = 0x0a0d0d0a,
  Card = 1,
  OldPacket = 2,
  SimplePacket = 3,
  Statistics = 5,
  Packet = 6
}

interface Clock {
  /** Ticks in a second. */
  ticks: bigint
  /** Seconds to add. */
  offset: bigint
}

/** Options are a number, a length and a value that is filled up to four bytes. */
export function* readOptions(bytes: Bytes, from: number, to: number, little: boolean): Generator<{ code: number; at: number; length: number }> {
  for (let at = from; at + 4 <= to; ) {
    const [code, length] = [bytes.u16(at, little), bytes.u16(at + 2, little)]
    if (code === 0 || at + 4 + length > to) return
    yield { code, at: at + 4, length }
    at += 4 + length + (-length & 3)
  }
}

function openPcapng(reader: Reader): CaptureFile {
  const file: CaptureFile = {
    format: 'pcapng',
    cards: [],
    *packets() {
      let little = true
      /** The first card of this section in `file.cards`. */
      let first = 0
      const clocks: Clock[] = []
      let n = 1
      try {
        for (let at = 0; at < reader.size; ) {
          const start = reader.at(at, 12)
          const type = start.bytes.u32(start.at, little)
          if (type === Block.Section) {
            const order = start.bytes.u32(start.at + 8, true)
            if (order !== 0x1a2b3c4d && order !== 0x4d3c2b1a) return void (file.problem = damaged(n))
            little = order === 0x1a2b3c4d
            first = file.cards.length
          }
          const size = start.bytes.u32(start.at + 4, little)
          if (size < 12 || size % 4 !== 0 || size > 2 * LONGEST) return void (file.problem = damaged(n))
          const isPacket = type === Block.Packet || type === Block.OldPacket || type === Block.SimplePacket
          if (type === Block.Card || type === Block.Statistics || isPacket) {
            const { bytes, at: body } = reader.at(at, size)
            const u32 = (i: number): number => bytes.u32(body + i, little)
            const end = body + size - 4
            if (type === Block.Card) {
              const card: CaptureCard = { linkType: bytes.u16(body + 8, little) }
              const clock: Clock = { ticks: 1_000_000n, offset: 0n }
              for (const o of readOptions(bytes, body + 16, end, little)) {
                if (o.code === 2 || (o.code === 3 && card.name == null)) card.name = bytes.text(o.at, o.at + o.length)
                if (o.code === 9 && o.length === 1) {
                  const power = bytes.u8(o.at)
                  clock.ticks = (power & 0x80 ? 2n : 10n) ** BigInt(power & 0x7f)
                }
                if (o.code === 14 && o.length === 8) clock.offset = BigInt.asIntN(64, bytes.u64(o.at, little))
                if (o.code === 13 && o.length === 1) card.checkBytes = bytes.u8(o.at)
              }
              file.cards.push(card)
              clocks.push(clock)
            } else if (type === Block.Statistics) {
              const card = file.cards[first + u32(8)] as CaptureCard | undefined
              for (const o of readOptions(bytes, body + 20, end, little)) if (o.code === 5 && o.length === 8 && card != null) card.dropped = Number(bytes.u64(o.at, little))
            } else {
              const isSimple = type === Block.SimplePacket
              const card = first + (isSimple ? 0 : type === Block.Packet ? u32(8) : bytes.u16(body + 8, little))
              if (card >= file.cards.length) return void (file.problem = damaged(n))
              const head = isSimple ? 12 : 28
              const fullLength = isSimple ? u32(8) : u32(24)
              const length = isSimple ? Math.min(fullLength, size - 16) : u32(20)
              if (length > size - head - 4) return void (file.problem = damaged(n))
              const { ticks, offset } = clocks[card]
              const time = isSimple ? null : (((BigInt(u32(12)) << 32n) | BigInt(u32(16))) * 1_000_000_000n) / ticks + offset * 1_000_000_000n
              yield { at: at + head, length, fullLength: Math.max(length, fullLength), time, card }
              n++
            }
          }
          at += size
        }
      } catch (err) {
        if (!(err instanceof CutOffError)) throw err
        file.problem = cutOff(n)
      }
    }
  }
  return file
}
