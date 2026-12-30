import { appOf, PROTOCOLS } from './protocols'
import { Bytes, joined } from './bytes'
import { bytesText, dissect, rawLayer, type Dissection, type Field, type Layer } from './decode'
import { readOptions } from './file'
import { Content, UNREADABLE, type CaptureIndex, type Piece } from './index-file'
import { byLinkType } from './link'
import { NOTES } from './tcp-notes'
import { RST } from './transport'

// ---------------------------------------------------------------------------
// Reads one packet of an index again, this time for a person to look at.
// ---------------------------------------------------------------------------

/** One line of the list. */
export interface PacketRow {
  /** From 1. */
  no: number
  /** Seconds since the first packet. */
  time: number
  from: string
  to: string
  protocol: string
  length: number
  info: string
  talk: number
  /** Ids of NOTES. */
  notes: string[]
  isUnreadable: boolean
}

export interface ShownLayer extends Omit<Layer, 'fields' | 'info'> {
  name: string
  fields: Field[]
  info?: string
}
export interface ShownBytes {
  title: string
  bytes: Uint8Array
}
export interface ShownPacket extends PacketRow {
  /** Nanoseconds since 1970, as text. */
  at: string | null
  recorded: number
  card?: string
  comments: string[]
  layers: ShownLayer[]
  sources: ShownBytes[]
  problems: string[]
}

/** A message of this size is read whole, and of a longer one only the start. */
const MOST = 1024 * 1024

export interface Opened {
  d: Dissection
  sources: Bytes[]
  /** The packets that each source came from, counted from 1. */
  from: number[][]
}

function readPieces(index: CaptureIndex, pieces: readonly Piece[]): Bytes {
  const parts: Uint8Array[] = []
  let left = MOST
  for (const p of pieces) {
    if (left <= 0) break
    parts.push(index.source.read(p.at, Math.min(left, p.length)))
    left -= p.length
  }
  return new Bytes(joined(parts))
}

/** All layers of a packet, with the messages that it completes. */
export function openPacket(index: CaptureIndex, i: number): Opened {
  const { packets } = index
  const own = new Bytes(index.source.read(packets.at[i], index.lengthOf(i)))
  let d = dissect(own, byLinkType(index.cards[packets.card[i]].linkType))
  const sources = [own]
  const from = [[i + 1]]
  const whole = index.wholes.get(i)
  if (whole != null && d.piece != null) {
    sources.push(readPieces(index, whole))
    from.push(whole.map((p) => p.packet + 1))
    d = dissect(sources[1], d.piece.next, { ...d, piece: undefined }, 1)
  }
  const { payload } = d
  // The end of a connection can complete a message without having any bytes of it
  if (payload == null || (payload.to <= payload.from && packets.content[i] !== Content.Listed)) return { d, sources, from }
  const source = sources.length - 1
  const app = appOf(PROTOCOLS[packets.protocol[i]].id)
  const add = (b: Bytes, at: number, end: number, n: number): void => {
    if (app != null) dissect(b, app.decode, d, n, at, end)
  }
  const content = packets.content[i] as Content
  if (app == null || content === Content.Part) {
    if (content !== Content.Part) d.layers.push(rawLayer(payload.from, payload.to, source))
  } else if (d.kind === 'udp' || content !== Content.Listed) add(sources[source], payload.from, payload.to, source)
  else {
    const start = packets.at[i]
    for (const pieces of index.messages.get(i) ?? []) {
      const [first] = pieces
      if (pieces.length === 1 && first.packet === i && source === 0) add(own, first.at - start, first.at - start + first.length, 0)
      else if (pieces.length > 0) {
        sources.push(readPieces(index, pieces))
        from.push([...new Set(pieces.map((p) => p.packet + 1))])
        const b = sources[sources.length - 1]
        add(b, 0, b.size, sources.length - 1)
      }
    }
  }
  return { d, sources, from }
}

const APP_FROM = PROTOCOLS.findIndex((p) => p.id === 'udp') + 1
const isApp = (layer: Layer): boolean => PROTOCOLS.findIndex((p) => p.id === layer.protocol) >= APP_FROM

/** What the packet does, in one line. */
export function infoOf(index: CaptureIndex, i: number, d: Dissection): string {
  const { packets } = index
  const say = (layer: Layer | undefined): string => {
    try {
      return layer?.info?.() ?? ''
    } catch {
      return 'It ends before it should'
    }
  }
  const apps = d.layers.filter(isApp)
  const notes = NOTES.filter((_, n) => packets.notes[i] & (1 << n)).map((n) => n.name)
  let info = apps.length > 0 ? apps.slice(0, 3).map(say).join('. ') + (apps.length > 3 ? ` and ${apps.length - 3} more` : '') : ''
  if (info === '') {
    const layer = [...d.layers].reverse().find((l) => l.info != null && l.protocol !== 'data') ?? d.layers.at(-1)
    info = say(layer)
    if (d.tcp != null && d.tcp.flags & RST && index.talks[packets.talk[i]].opened === 'refused') info = 'Refuses the connection'
    if (packets.endsIn[i] > 0) info = `Part of what packet ${packets.endsIn[i]} completes`
  }
  return [...notes, info].filter((t) => t !== '').join('. ')
}

export function rowOf(index: CaptureIndex, i: number, opened = openPacket(index, i)): PacketRow {
  const { packets, names } = index
  return {
    no: i + 1,
    time: packets.time[i] / 1e9,
    from: names[packets.from[i]],
    to: names[packets.to[i]],
    protocol: PROTOCOLS[packets.protocol[i]].name,
    length: packets.full[i],
    info: infoOf(index, i, opened.d),
    talk: packets.talk[i],
    notes: NOTES.filter((_, n) => packets.notes[i] & (1 << n)).map((n) => n.id),
    isUnreadable: (packets.notes[i] & UNREADABLE) !== 0
  }
}

export function showPacket(index: CaptureIndex, i: number): ShownPacket {
  const opened = openPacket(index, i)
  const { d, sources, from } = opened
  const { packets } = index
  const recorded = packets.length[i]
  const short = packets.full[i] - recorded
  return {
    ...rowOf(index, i, opened),
    at: index.base == null ? null : String(index.base + BigInt(packets.time[i])),
    recorded,
    ...(index.cards[packets.card[i]].name != null ? { card: index.cards[packets.card[i]].name } : {}),
    comments: commentsOf(index, i),
    problems: [...d.problems.filter((p) => short === 0 || !p.startsWith('It ends')), ...(short > 0 ? [`Only ${recorded} of its ${bytesText(packets.full[i])} were recorded.`] : []), ...d.layers.flatMap((l) => l.problem ?? [])],
    layers: d.layers.map(({ fields, info, ...layer }) => {
      const text = info != null ? safe(info) : undefined
      return { ...layer, name: PROTOCOLS.find((p) => p.id === layer.protocol)?.name ?? layer.protocol, fields: fields(), ...(text != null ? { info: text } : {}) }
    }),
    sources: sources.map((b, n) => ({ title: n === 0 ? 'Packet' : `Put together from packets ${listed(from[n])}`, bytes: b.data }))
  }
}
const safe = (info: () => string): string | undefined => {
  try {
    return info()
  } catch {
    return undefined
  }
}
const listed = (all: readonly number[]): string => (all.length > 6 ? `${all.slice(0, 5).join(', ')} and ${all.length - 5} more` : all.join(', '))

/** What people wrote about a packet, which pcapng keeps right behind it. */
function commentsOf(index: CaptureIndex, i: number): string[] {
  if (index.file.format !== 'pcapng') return []
  const { packets, source } = index
  const start = packets.at[i] - 28
  const head = new Bytes(source.read(start, 28))
  const little = head.u32(4, true) < 64 * 1024 * 1024
  if (head.u32(0, little) !== 6) return []
  const size = head.u32(4, little)
  const from = 28 + packets.length[i] + (-packets.length[i] & 3)
  if (from >= size - 4) return []
  const b = new Bytes(source.read(start, size))
  return [...readOptions(b, from, size - 4, little)].filter((o) => o.code === 1).map((o) => b.text(o.at, o.at + o.length))
}
