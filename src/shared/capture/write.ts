import { joined } from './bytes'

// ---------------------------------------------------------------------------
// Makes captures: a file with some packets of another one, and the example
// that the lesson and the tests use.
// ---------------------------------------------------------------------------

const TEXT = new TextEncoder()
const u16 = (n: number): number[] => [(n >>> 8) & 255, n & 255]
const u32 = (n: number): number[] => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const u16le = (n: number): number[] => [n & 255, (n >>> 8) & 255]
const u32le = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24]

export interface PacketToWrite {
  bytes: Uint8Array
  /** Nanoseconds since 1970. */
  time: bigint
  /** When it was longer on the network than what was recorded. */
  fullLength?: number
  /** A number in the list of cards. */
  card?: number
  comment?: string
}

const padded = (length: number): number[] => Array<number>(-length & 3).fill(0)
const option = (code: number, value: Uint8Array): Uint8Array => joined([new Uint8Array([...u16le(code), ...u16le(value.length)]), value, new Uint8Array(padded(value.length))])
const block = (type: number, ...body: Uint8Array[]): Uint8Array => {
  const size = body.reduce((sum, b) => sum + b.length, 0) + 12
  return joined([new Uint8Array([...u32le(type), ...u32le(size)]), ...body, new Uint8Array(u32le(size))])
}
const END = new Uint8Array(4)

/** The start of a pcapng file: what follows it are packets. */
export const pcapngHead = (cards: ReadonlyArray<{ linkType: number; name?: string }>): Uint8Array =>
  joined([
    block(0x0a0d0d0a, new Uint8Array([...u32le(0x1a2b3c4d), 1, 0, 0, 0, ...Array<number>(8).fill(255)]), option(4, TEXT.encode('Shopfloor')), END),
    ...cards.map(({ linkType, name }) => block(1, new Uint8Array([...u16le(linkType), 0, 0, 0, 0, 0, 0]), ...(name != null ? [option(2, TEXT.encode(name))] : []), option(9, new Uint8Array([9])), END))
  ])
export function pcapngPacket({ bytes, time, fullLength = bytes.length, card = 0, comment }: PacketToWrite): Uint8Array {
  const stamp = BigInt.asUintN(64, time)
  const head = new Uint8Array([...u32le(card), ...u32le(Number(stamp >> 32n)), ...u32le(Number(stamp & 0xffffffffn)), ...u32le(bytes.length), ...u32le(fullLength)])
  return block(6, head, bytes, new Uint8Array(padded(bytes.length)), ...(comment != null ? [option(1, TEXT.encode(comment)), END] : []))
}
export const pcapng = (packets: readonly PacketToWrite[], cards: ReadonlyArray<{ linkType: number; name?: string }> = [{ linkType: 1 }]): Uint8Array => joined([pcapngHead(cards), ...packets.map(pcapngPacket)])

/** The older format. It has whole microseconds, unless `isNano`. */
export function pcap(packets: readonly PacketToWrite[], { linkType = 1, isNano = false, isBigEndian = false } = {}): Uint8Array {
  const [two, four] = isBigEndian ? [u16, u32] : [u16le, u32le]
  return joined([
    new Uint8Array([...four(isNano ? 0xa1b23c4d : 0xa1b2c3d4), ...two(2), ...two(4), ...four(0), ...four(0), ...four(262144), ...four(linkType)]),
    ...packets.flatMap(({ bytes, time, fullLength = bytes.length }) => [new Uint8Array([...four(Number(time / 1_000_000_000n)), ...four(Number(time % 1_000_000_000n) / (isNano ? 1 : 1000)), ...four(bytes.length), ...four(fullLength)]), bytes])
  ])
}

// ---- The packets themselves ----

const macBytes = (mac: string): number[] => mac.split(':').map((x) => parseInt(x, 16))
export const ipBytes = (address: string): number[] => address.split('.').map(Number)
function checksum(bytes: readonly number[]): number {
  let sum = 0
  for (let i = 0; i < bytes.length; i += 2) sum += (bytes[i] << 8) | (bytes[i + 1] ?? 0)
  while (sum > 0xffff) sum = (sum & 0xffff) + (sum >>> 16)
  return ~sum & 0xffff
}

export interface Host {
  mac: string
  ip: string
}
export const ethernetPacket = (from: string, to: string, type: number, content: readonly number[]): Uint8Array => new Uint8Array([...macBytes(to), ...macBytes(from), ...u16(type), ...content])

let number = 1
export function ipPacket(from: Host, to: Host, protocol: number, content: readonly number[], { split = 0, id = number++ & 0xffff } = {}): Uint8Array {
  const head = [0x45, 0, ...u16(20 + content.length), ...u16(id), ...u16(split), 64, protocol, 0, 0, ...ipBytes(from.ip), ...ipBytes(to.ip)]
  head.splice(10, 2, ...u16(checksum(head)))
  return ethernetPacket(from.mac, to.mac, 0x0800, [...head, ...content])
}
const withSum = (from: Host, to: Host, protocol: number, content: number[], at: number): number[] => {
  content.splice(at, 2, ...u16(checksum([...ipBytes(from.ip), ...ipBytes(to.ip), 0, protocol, ...u16(content.length), ...content])))
  return content
}
export const udpPacket = (from: Host, fromPort: number, to: Host, toPort: number, content: Uint8Array | readonly number[]): Uint8Array =>
  ipPacket(from, to, 17, withSum(from, to, 17, [...u16(fromPort), ...u16(toPort), ...u16(8 + content.length), 0, 0, ...content], 6))

export interface TcpToWrite {
  seq: number
  ack?: number
  flags: number
  window?: number
  content?: Uint8Array | readonly number[]
  options?: readonly number[]
}
export function tcpPacket(from: Host, fromPort: number, to: Host, toPort: number, { seq, ack = 0, flags, window = 64240, content = [], options = [] }: TcpToWrite): Uint8Array {
  const head = [...u16(fromPort), ...u16(toPort), ...u32(seq >>> 0), ...u32(ack >>> 0), ((20 + options.length) / 4) << 4, flags, ...u16(window), 0, 0, 0, 0, ...options]
  return ipPacket(from, to, 6, withSum(from, to, 6, [...head, ...content], 16))
}
export const icmpPacket = (from: Host, to: Host, type: number, code: number, rest: readonly number[]): Uint8Array => {
  const all = [type, code, 0, 0, ...rest]
  all.splice(2, 2, ...u16(checksum(all)))
  return ipPacket(from, to, 1, all)
}
export const arpPacket = (operation: 1 | 2, from: Host, to: Host): Uint8Array =>
  ethernetPacket(from.mac, operation === 1 ? 'ff:ff:ff:ff:ff:ff' : to.mac, 0x0806, [0, 1, 8, 0, 6, 4, 0, operation, ...macBytes(from.mac), ...ipBytes(from.ip), ...macBytes(operation === 1 ? '00:00:00:00:00:00' : to.mac), ...ipBytes(to.ip)])

export const textBytes = (text: string): number[] => [...TEXT.encode(text)]
export const dnsName = (name: string): number[] => [...name.split('.').flatMap((label) => [label.length, ...textBytes(label)]), 0]
/** A question for an address, or its answer. A `code` says why there is none. */
export function dnsMessage(id: number, name: string, { type = 1, answer, code = 0 }: { type?: number; answer?: readonly number[] | null; code?: number } = {}): number[] {
  const isAnswer = answer !== undefined
  return [...u16(id), isAnswer ? 0x81 : 1, isAnswer ? 0x80 | code : 0, 0, 1, 0, answer != null ? 1 : 0, 0, 0, 0, 0, ...dnsName(name), ...u16(type), 0, 1, ...(answer != null ? [0xc0, 12, ...u16(type), 0, 1, ...u32(300), ...u16(answer.length), ...answer] : [])]
}
export { u16 as twoBytes, u32 as fourBytes }
