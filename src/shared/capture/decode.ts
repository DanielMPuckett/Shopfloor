import { Bytes, CutOffError } from './bytes'

// ---------------------------------------------------------------------------
// Takes a packet apart, one protocol after the other. A decoder says at once
// what the next one needs, and makes the list of fields and the sentence only
// when somebody asks: most packets of a capture are never looked at.
// ---------------------------------------------------------------------------

export interface Field {
  /** What an expert filter calls it, such as `tcp.port`. These are the names that Wireshark uses. */
  id?: string
  label: string
  value: string | number | boolean
  /** What a person sees, when it isn't simply the value. */
  text?: string
  /** Where it is in the layer's bytes. */
  at: number
  length: number
  inside?: Field[]
}

export interface Layer {
  /** From `protocols.ts`. */
  protocol: string
  at: number
  end: number
  fields: () => Field[]
  /** What the packet does, in plain words. */
  info?: () => string
  /** What is wrong with it. */
  problem?: string
  /** Which bytes it is in. 0 is the packet, and others are messages that were put together from several packets. */
  source: number
}

export interface Step {
  layer: Omit<Layer, 'source'>
  /** Null when it is known that something follows, but not what. */
  next?: Decoder | null
  from?: number
  to?: number
}
export type Decoder = (b: Bytes, at: number, end: number, packet: Dissection) => Step

export interface TcpHead {
  seq: number
  ack: number
  flags: number
  window: number
  /** The options that change how later packets are read. */
  scale?: number
  mss?: number
  hasSack: boolean
}

/** What is known of a packet once its headers are read. */
export interface Dissection {
  layers: Layer[]
  /** Addresses, from the innermost layer that has them. */
  from?: string
  to?: string
  kind?: 'tcp' | 'udp'
  fromPort?: number
  toPort?: number
  tcp?: TcpHead
  /** What TCP or UDP carries. */
  payload?: { from: number; to: number; /** How long it was on the network. */ full: number }
  /** A piece of a larger packet that was split on its way. */
  piece?: { key: string; offset: number; more: boolean; from: number; to: number; next: Decoder | null }
  /** It is inside a message about it. */
  isQuoted?: true
  /** Bytes that were on the network but not recorded. */
  cut?: number
  problems: string[]
}

/** More than any real packet has. Tunnels in tunnels could go on forever. */
const MOST_LAYERS = 24

export function dissect(b: Bytes, first: Decoder | null, packet: Dissection = { layers: [], problems: [] }, source = 0, from = 0, to = b.size): Dissection {
  let next: Decoder | null | undefined = first
  let [at, end] = [from, to]
  while (next != null && at <= end) {
    if (packet.layers.length >= MOST_LAYERS) {
      packet.problems.push('It has more layers than Shopfloor reads.')
      break
    }
    try {
      const step: Step = next(b, at, end, packet)
      packet.layers.push({ ...step.layer, source })
      next = step.next
      at = step.from ?? step.layer.end
      end = Math.min(step.to ?? end, end)
    } catch (err) {
      if (!(err instanceof CutOffError)) throw err
      packet.problems.push('It ends before it should.')
      next = null
    }
  }
  if (next === null && at < end && packet.payload == null && packet.piece == null) packet.layers.push(rawLayer(at, end, source))
  return packet
}

export const rawLayer = (at: number, end: number, source: number): Layer => ({
  protocol: 'data',
  at,
  end,
  source,
  fields: () => [{ id: 'data.len', label: 'Length', value: end - at, text: bytesText(end - at), at, length: end - at }],
  info: () => `${bytesText(end - at)} that Shopfloor can’t read`
})

export const bytesText = (n: number): string => (n === 1 ? '1 byte' : `${n} bytes`)
export const hexText = (value: number, digits = 2): string => `0x${value.toString(16).padStart(digits, '0')}`

/** The fields of a layer. A field that would go past the end is left out, and so is what follows it. */
export function fieldsOf(b: Bytes, fill: (f: FieldList) => void): Field[] {
  const list = new FieldList(b)
  try {
    fill(list)
  } catch (err) {
    if (!(err instanceof CutOffError)) throw err
    list.all.push({ label: 'Problem', value: 'It ends before it should', at: b.size, length: 0 })
  }
  return list.all
}

export class FieldList {
  readonly all: Field[] = []
  constructor(readonly b: Bytes) {}
  add(id: string | undefined, label: string, at: number, length: number, value: Field['value'], text?: string): Field {
    const field: Field = { ...(id != null ? { id } : {}), label, value, ...(text != null ? { text } : {}), at, length }
    this.all.push(field)
    return field
  }
  /** A whole number of one to four bytes. */
  num(id: string, label: string, at: number, length: 1 | 2 | 3 | 4, text?: (value: number) => string): number {
    const { b } = this
    const value = length === 1 ? b.u8(at) : length === 2 ? b.u16(at) : length === 3 ? b.u24(at) : b.u32(at)
    this.add(id, label, at, length, value, text?.(value))
    return value
  }
  hex(id: string, label: string, at: number, length: 1 | 2 | 3 | 4): number {
    return this.num(id, label, at, length, (value) => hexText(value, 2 * length))
  }
  bytes(id: string | undefined, label: string, at: number, length: number): void {
    const shown = Math.min(length, 64)
    this.add(id, label, at, length, this.b.hex(at, at + shown) + (shown < length ? '…' : ''))
  }
  text(id: string | undefined, label: string, at: number, length: number): string {
    const value = this.b.text(at, at + length)
    this.add(id, label, at, length, value)
    return value
  }
  /** A field with others inside it. */
  group(label: string, at: number, length: number, value: Field['value'], fill: (inner: FieldList) => void, id?: string, text?: string): void {
    const field = this.add(id, label, at, length, value, text)
    field.inside = fieldsOf(this.b, fill)
  }
}
