// ---------------------------------------------------------------------------
// Reads numbers and text from the bytes of a packet. Packets come from
// strangers, so each read says when it would go past the end.
// ---------------------------------------------------------------------------

/** A packet that ends before it should: it was cut when it was recorded, it is damaged, or it lies about its length. */
export class CutOffError extends Error {
  constructor() {
    super('The bytes end before they should.')
  }
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'))
const LATIN = new TextDecoder('latin1')
const UTF8 = new TextDecoder('utf-8')

export class Bytes {
  private readonly view: DataView
  constructor(readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  }
  get size(): number {
    return this.data.length
  }
  /** Whether there are this many bytes from here on. */
  has(at: number, length: number): boolean {
    return at >= 0 && length >= 0 && at + length <= this.data.length
  }
  private check(at: number, length: number): void {
    if (!this.has(at, length)) throw new CutOffError()
  }
  u8(at: number): number {
    this.check(at, 1)
    return this.data[at]
  }
  u16(at: number, little = false): number {
    this.check(at, 2)
    return this.view.getUint16(at, little)
  }
  u24(at: number): number {
    this.check(at, 3)
    return this.view.getUint16(at) * 256 + this.data[at + 2]
  }
  u32(at: number, little = false): number {
    this.check(at, 4)
    return this.view.getUint32(at, little)
  }
  i32(at: number): number {
    this.check(at, 4)
    return this.view.getInt32(at)
  }
  u64(at: number, little = false): bigint {
    this.check(at, 8)
    return this.view.getBigUint64(at, little)
  }
  part(from: number, to: number): Uint8Array {
    this.check(from, to - from)
    return this.data.subarray(from, to)
  }
  hex(from: number, to: number, between = ''): string {
    return hexOf(this.part(from, to), between)
  }
  /** One character for each byte. */
  ascii(from: number, to: number): string {
    return LATIN.decode(this.part(from, to))
  }
  text(from: number, to: number): string {
    return UTF8.decode(this.part(from, to))
  }
  mac(at: number): string {
    return this.hex(at, at + 6, ':')
  }
  ipv4(at: number): string {
    this.check(at, 4)
    const { data } = this
    return `${data[at]}.${data[at + 1]}.${data[at + 2]}.${data[at + 3]}`
  }
  ipv6(at: number): string {
    return ipv6Text(this.part(at, at + 16))
  }
}

export const hexOf = (bytes: Uint8Array, between = ''): string => {
  let text = ''
  for (let i = 0; i < bytes.length; i++) text += (i > 0 ? between : '') + HEX[bytes[i]]
  return text
}

/** The short way to write it (RFC 5952): the longest row of zeros is left out. */
export function ipv6Text(bytes: Uint8Array): string {
  const words = Array.from({ length: 8 }, (_, i) => bytes[2 * i] * 256 + bytes[2 * i + 1])
  let [best, length] = [-1, 1]
  for (let i = 0; i < 8; i++) {
    let end = i
    while (end < 8 && words[end] === 0) end++
    if (end - i > length) [best, length] = [i, end - i]
  }
  const hex = words.map((w) => w.toString(16))
  if (best === 0 && length === 6 && words[6] !== 0) return `::${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`
  if (best === 0 && length === 5 && words[5] === 0xffff) return `::ffff:${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`
  return best < 0 ? hex.join(':') : `${hex.slice(0, best).join(':')}::${hex.slice(best + length).join(':')}`
}

export function joined(parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}
