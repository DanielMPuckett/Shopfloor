import { bytesText, fieldsOf, type Decoder, type TcpHead } from './decode'

export const FIN = 1, SYN = 2, RST = 4, PSH = 8, ACK = 16
const FLAGS: ReadonlyArray<readonly [bit: number, id: string, name: string, label: string]> = [
  [0x100, 'ns', 'NS', 'Hides congestion'], [0x80, 'cwr', 'CWR', 'Slowed down'], [0x40, 'ece', 'ECE', 'Met congestion'], [0x20, 'urg', 'URG', 'Urgent'],
  [ACK, 'ack', 'ACK', 'Confirms what arrived'], [PSH, 'push', 'PSH', 'Hand over at once'], [RST, 'reset', 'RST', 'Breaks off'], [SYN, 'syn', 'SYN', 'Opens'], [FIN, 'fin', 'FIN', 'Closes']
]
export const flagNames = (flags: number): string => FLAGS.filter(([bit]) => flags & bit).map(([, , name]) => name).reverse().join(', ')

export const tcp: Decoder = (b, at, end, packet) => {
  const flags = b.u16(at + 12) & 0x1ff
  const head = (b.u8(at + 12) >> 4) * 4
  packet.kind = 'tcp'
  packet.fromPort = b.u16(at)
  packet.toPort = b.u16(at + 2)
  const own: TcpHead = { seq: b.u32(at + 4), ack: b.u32(at + 8), flags, window: b.u16(at + 14), hasSack: false }
  b.u32(at + 16)
  const isBroken = head < 20
  const body = Math.min(end, at + Math.max(20, head))
  const options: Array<{ kind: number; at: number; length: number }> = []
  for (let i = at + 20; i < body; ) {
    const kind = b.u8(i)
    if (kind === 0) break
    if (kind === 1) {
      i++
      continue
    }
    const length = i + 1 < body ? b.u8(i + 1) : 0
    if (length < 2 || i + length > body) break
    options.push({ kind, at: i, length })
    if (kind === 2 && length === 4) own.mss = b.u16(i + 2)
    if (kind === 3 && length === 3) own.scale = Math.min(14, b.u8(i + 2))
    if (kind === 5) own.hasSack = true
    i += length
  }
  packet.tcp = own
  if (!isBroken) packet.payload = { from: body, to: end, full: end - body + (packet.cut ?? 0) }
  return {
    layer: {
      protocol: 'tcp',
      at,
      end: body,
      ...(isBroken ? { problem: 'Its header is damaged.' } : {}),
      fields: () =>
        fieldsOf(b, (f) => {
          f.num('tcp.srcport', 'From port', at, 2)
          f.num('tcp.dstport', 'To port', at + 2, 2)
          f.num('tcp.seq_raw', 'Place in what is sent', at + 4, 4)
          f.num('tcp.ack_raw', 'Everything arrived up to', at + 8, 4)
          f.add('tcp.hdr_len', 'Header length', at + 12, 1, head, bytesText(head))
          f.group('Flags', at + 12, 2, flags, (inner) => {
            for (const [bit, id, , label] of FLAGS) inner.add(`tcp.flags.${id}`, label, at + (bit > 0x80 ? 12 : 13), 1, (flags & bit) !== 0, flags & bit ? 'Yes' : 'No')
          }, 'tcp.flags', flagNames(flags) || 'None')
          f.num('tcp.window_size_value', 'Room for', at + 14, 2)
          f.hex('tcp.checksum', 'Checksum', at + 16, 2)
          f.num('tcp.urgent_pointer', 'Urgent up to', at + 18, 2)
          for (const o of options) {
            if (o.kind === 2 && o.length === 4) f.num('tcp.options.mss_val', 'Longest piece', o.at + 2, 2, bytesText)
            else if (o.kind === 3 && o.length === 3) f.num('tcp.options.wscale.shift', 'Room is counted in', o.at + 2, 1, (n) => bytesText(2 ** Math.min(14, n)))
            else if (o.kind === 4) f.add('tcp.options.sack_perm', 'Can confirm pieces', o.at, o.length, true, 'Yes')
            else if (o.kind === 5) for (let i = o.at + 2; i + 8 <= o.at + o.length; i += 8) f.add(undefined, 'This piece arrived too', i, 8, `${b.u32(i)} to ${b.u32(i + 4)}`)
            else if (o.kind === 8 && o.length === 10) {
              f.num('tcp.options.timestamp.tsval', 'Clock of the sender', o.at + 2, 4)
              f.num('tcp.options.timestamp.tsecr', 'Clock of the other side', o.at + 6, 4)
            } else f.bytes(undefined, `Option ${o.kind}`, o.at, o.length)
          }
        }),
      info: () => tcpInfo(flags, end - body)
    }
  }
}

function tcpInfo(flags: number, length: number): string {
  const sends = length > 0 ? `Sends ${bytesText(length)}` : ''
  if (flags & RST) return 'Breaks off the connection'
  if (flags & SYN) return flags & ACK ? 'Agrees to the connection' : 'Opens a connection'
  if (flags & FIN) return sends === '' ? 'Closes its side' : `${sends} and closes its side`
  if (sends !== '') return sends
  return flags & ACK ? 'Confirms what arrived' : 'Sends nothing'
}

export const udp: Decoder = (b, at, end, packet) => {
  const length = b.u16(at + 4)
  packet.kind = 'udp'
  packet.fromPort = b.u16(at)
  packet.toPort = b.u16(at + 2)
  const stop = length === 0 ? end : Math.min(end, at + Math.max(8, length))
  packet.payload = { from: at + 8, to: stop, full: Math.max(0, length - 8) }
  return {
    layer: {
      protocol: 'udp',
      at,
      end: at + 8,
      ...(length !== 0 && length < 8 ? { problem: 'Its length is wrong.' } : {}),
      fields: () =>
        fieldsOf(b, (f) => {
          f.num('udp.srcport', 'From port', at, 2)
          f.num('udp.dstport', 'To port', at + 2, 2)
          f.num('udp.length', 'Length', at + 4, 2, bytesText)
          f.hex('udp.checksum', 'Checksum', at + 6, 2)
        }),
      info: () => `Sends ${bytesText(stop - at - 8)}`
    }
  }
}
