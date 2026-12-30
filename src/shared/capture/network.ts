import type { Bytes } from './bytes'
import { dissect, fieldsOf, hexText, type Decoder, type FieldList } from './decode'
import { byEtherType, ethernet } from './link'
import { tcp, udp } from './transport'

export const IP_PROTOCOLS: Readonly<Record<number, string>> = {
  0: 'Hop-by-hop options', 1: 'ICMP', 2: 'IGMP', 4: 'IPv4', 6: 'TCP', 17: 'UDP', 41: 'IPv6', 43: 'Routing', 44: 'Fragment', 47: 'GRE', 50: 'ESP', 51: 'AH', 58: 'ICMPv6', 59: 'Nothing', 60: 'Destination options', 88: 'EIGRP', 89: 'OSPF', 103: 'PIM', 112: 'VRRP', 132: 'SCTP'
}
const protocolText = (n: number): string => `${IP_PROTOCOLS[n] ?? 'Unknown'} (${n})`
const DECODERS: Readonly<Record<number, () => Decoder>> = { 1: () => icmp, 2: () => igmp, 4: () => ip, 6: () => tcp, 17: () => udp, 41: () => ipv6, 47: () => gre, 58: () => icmpv6 }
const byProtocol = (n: number): Decoder | null => DECODERS[n]?.() ?? null
const yesNo = (is: boolean): string => (is ? 'Yes' : 'No')

export const arp: Decoder = (b, at, end) => {
  const [hardware, network, operation] = [b.u8(at + 4), b.u8(at + 5), b.u16(at + 6)]
  const from = at + 8
  const isUsual = hardware === 6 && network === 4
  const size = 8 + 2 * (hardware + network)
  b.part(at, at + size)
  const [fromMac, fromIp, toMac, toIp] = [from, from + 6, from + 10, from + 16]
  return {
    layer: {
      protocol: 'arp',
      at,
      end: Math.min(end, at + size),
      fields: () =>
        fieldsOf(b, (f) => {
          f.num('arp.opcode', 'Message', at + 6, 2, (n) => (n === 1 ? 'Question (1)' : n === 2 ? 'Answer (2)' : String(n)))
          if (!isUsual) return f.bytes(undefined, 'Addresses', from, size - 8)
          f.add('arp.src.hw_mac', 'From hardware address', fromMac, 6, b.mac(fromMac))
          f.add('arp.src.proto_ipv4', 'From address', fromIp, 4, b.ipv4(fromIp))
          f.add('arp.dst.hw_mac', 'To hardware address', toMac, 6, b.mac(toMac))
          f.add('arp.dst.proto_ipv4', 'To address', toIp, 4, b.ipv4(toIp))
        }),
      info: () => {
        if (!isUsual) return operation === 1 ? 'Asks for an address' : 'Answers for an address'
        const [asker, asked] = [b.ipv4(fromIp), b.ipv4(toIp)]
        if (asker === asked) return `Tells everyone that ${asker} is at ${b.mac(fromMac)}`
        if (operation === 1) return asker === '0.0.0.0' ? `Asks whether anyone has ${asked}` : `Asks who has ${asked}, for ${asker}`
        return operation === 2 ? `Answers that ${asker} is at ${b.mac(fromMac)}` : `Message ${operation} about an address`
      }
    },
  }
}

export const ip: Decoder = (b, at, end, packet) => {
  const head = (b.u8(at) & 15) * 4
  const total = b.u16(at + 2)
  const [split, protocol] = [b.u16(at + 6), b.u8(at + 9)]
  const offset = (split & 0x1fff) * 8
  const more = (split & 0x2000) !== 0
  packet.from = b.ipv4(at + 12)
  packet.to = b.ipv4(at + 16)
  const isBroken = head < 20 || b.u8(at) >> 4 !== 4
  // The computer that records can leave the length to its network card, and then it is 0
  const stop = total === 0 ? end : Math.min(end, at + total)
  packet.cut = total === 0 ? 0 : Math.max(0, at + total - end)
  const next = isBroken ? null : byProtocol(protocol)
  const isPiece = offset > 0 || more
  if (isPiece) packet.piece = { key: `${packet.from} ${packet.to} ${protocol} ${b.u16(at + 4)}`, offset, more, from: at + head, to: stop, next }
  return {
    layer: {
      protocol: 'ip',
      at,
      end: Math.min(end, at + Math.max(20, head)),
      ...(isBroken ? { problem: 'Its header is damaged.' } : {}),
      fields: () =>
        fieldsOf(b, (f) => {
          f.add('ip.version', 'Version', at, 1, b.u8(at) >> 4)
          f.add('ip.hdr_len', 'Header length', at, 1, head, `${head} bytes`)
          f.add('ip.dsfield.dscp', 'Priority class', at + 1, 1, b.u8(at + 1) >> 2)
          f.add('ip.dsfield.ecn', 'Congestion', at + 1, 1, b.u8(at + 1) & 3, ['Not told', 'Can tell', 'Can tell', 'Met on the way'][b.u8(at + 1) & 3])
          f.num('ip.len', 'Length', at + 2, 2, (n) => `${n} bytes`)
          f.hex('ip.id', 'Number', at + 4, 2)
          f.add('ip.flags.df', 'Must not be split', at + 6, 1, (split & 0x4000) !== 0, yesNo((split & 0x4000) !== 0))
          f.add('ip.flags.mf', 'More pieces follow', at + 6, 1, more, yesNo(more))
          f.add('ip.frag_offset', 'Place of this piece', at + 6, 2, offset)
          f.num('ip.ttl', 'Hops left', at + 8, 1)
          f.num('ip.proto', 'Carries', at + 9, 1, protocolText)
          f.hex('ip.checksum', 'Checksum', at + 10, 2)
          f.add('ip.src', 'From', at + 12, 4, b.ipv4(at + 12))
          f.add('ip.dst', 'To', at + 16, 4, b.ipv4(at + 16))
          if (head > 20) f.bytes(undefined, 'Options', at + 20, head - 20)
        }),
      info: () => (isPiece ? `A piece of a larger packet, from byte ${offset} on` : `Carries ${protocolText(protocol)}`)
    },
    next: isPiece ? null : next,
    from: at + head,
    to: stop
  }
}

export const ipv6: Decoder = (b, at, end, packet) => {
  const length = b.u16(at + 4)
  packet.from = b.ipv6(at + 8)
  packet.to = b.ipv6(at + 24)
  let protocol = b.u8(at + 6)
  let i = at + 40
  const stop = length === 0 ? end : Math.min(end, i + length)
  packet.cut = length === 0 ? 0 : Math.max(0, i + length - end)
  const extra: Array<{ kind: number; at: number; length: number }> = []
  // Headers that can stand between this one and what it carries
  while ([0, 43, 44, 51, 60, 135].includes(protocol) && i + 8 <= stop && packet.piece == null) {
    const kind = protocol
    const size = kind === 44 ? 8 : kind === 51 ? (b.u8(i + 1) + 2) * 4 : (b.u8(i + 1) + 1) * 8
    extra.push({ kind, at: i, length: size })
    protocol = b.u8(i)
    if (kind === 44) {
      const split = b.u16(i + 2)
      if (split >> 3 > 0 || (split & 1) !== 0) packet.piece = { key: `${packet.from} ${packet.to} ${b.u32(i + 4)}`, offset: split & ~7, more: (split & 1) !== 0, from: i + 8, to: stop, next: byProtocol(protocol) }
    }
    i += size
  }
  const { piece } = packet
  return {
    layer: {
      protocol: 'ipv6',
      at,
      end: Math.min(i, stop),
      fields: () =>
        fieldsOf(b, (f) => {
          f.add('ipv6.version', 'Version', at, 1, b.u8(at) >> 4)
          f.add('ipv6.tclass', 'Priority class', at, 2, (b.u16(at) >> 4) & 0xff)
          f.add('ipv6.flow', 'Flow', at + 1, 3, b.u24(at + 1) & 0xfffff, hexText(b.u24(at + 1) & 0xfffff, 5))
          f.num('ipv6.plen', 'Length after this header', at + 4, 2, (n) => `${n} bytes`)
          f.num('ipv6.nxt', 'Carries', at + 6, 1, protocolText)
          f.num('ipv6.hlim', 'Hops left', at + 7, 1)
          f.add('ipv6.src', 'From', at + 8, 16, b.ipv6(at + 8))
          f.add('ipv6.dst', 'To', at + 24, 16, b.ipv6(at + 24))
          for (const e of extra) f.bytes(undefined, protocolText(e.kind), e.at, e.length)
        }),
      info: () => (piece != null ? `A piece of a larger packet, from byte ${piece.offset} on` : `Carries ${protocolText(protocol)}`)
    },
    next: piece != null ? null : protocol === 59 ? undefined : byProtocol(protocol),
    from: i,
    to: stop
  }
}

const gre: Decoder = (b, at) => {
  const [flags, type] = [b.u16(at), b.u16(at + 2)]
  const size = 4 + (flags & 0x8000 ? 4 : 0) + (flags & 0x2000 ? 4 : 0) + (flags & 0x1000 ? 4 : 0) + (flags & 7 && flags & 0x80 ? 4 : 0)
  return {
    layer: {
      protocol: 'gre',
      at,
      end: at + size,
      fields: () =>
        fieldsOf(b, (f) => {
          f.hex('gre.flags_and_version', 'Flags', at, 2)
          f.hex('gre.proto', 'Carries', at + 2, 2)
        }),
      info: () => 'A tunnel with another packet inside'
    },
    next: (flags & 7) !== 0 ? null : type === 0x6558 ? ethernet : byEtherType(type)
  }
}

const UNREACHABLE = ['The network can’t be reached', 'The computer can’t be reached', 'The protocol isn’t used there', 'Nothing listens on this port', 'The packet is too large and may not be split', 'The given route failed', 'The network is unknown', 'The computer is unknown', 'The computer is cut off', 'The network is forbidden', 'The computer is forbidden']
const icmpText = (type: number, code: number): string => {
  if (type === 3) return UNREACHABLE[code] ?? (code === 13 ? 'A firewall forbids it' : 'It can’t be reached')
  return { 0: 'Answers a ping', 4: 'Asks to send slower', 5: 'Points to a better route', 8: 'Ping', 9: 'A router says it is here', 10: 'Looks for a router', 11: code === 0 ? 'The packet took too many hops' : 'A piece of the packet is missing', 12: 'The packet has a wrong field', 13: 'Asks for the time', 14: 'Tells the time' }[type] ?? `Message ${type}`
}

function echo(f: FieldList, id: string, at: number, end: number): void {
  f.hex(`${id}.ident`, 'Number of the ping', at + 4, 2)
  f.num(`${id}.seq`, 'Count', at + 6, 2)
  if (end > at + 8) f.add('data.len', 'Extra bytes', at + 8, end - at - 8, end - at - 8)
}

export const icmp: Decoder = (b, at, end, packet) => {
  const [type, code] = [b.u8(at), b.u8(at + 1)]
  b.u16(at + 2)
  const isEcho = type === 0 || type === 8
  return {
    layer: {
      protocol: 'icmp',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.num('icmp.type', 'Message', at, 1, (n) => `${icmpText(n, code)} (${n})`)
          f.num('icmp.code', 'Reason', at + 1, 1)
          f.hex('icmp.checksum', 'Checksum', at + 2, 2)
          if (isEcho) echo(f, 'icmp', at, end)
          if (type === 5) f.add('icmp.redir_gw', 'Better router', at + 4, 4, b.ipv4(at + 4))
          if (type === 3 && code === 4) f.num('icmp.mtu', 'Longest packet', at + 6, 2, (n) => `${n} bytes`)
          if ([3, 4, 5, 11, 12].includes(type) && packet.isQuoted == null) about(f, b, at + 8, end)
        }),
      info: () => icmpText(type, code) + (isEcho && b.has(at + 6, 2) ? `, number ${b.u16(at + 6)}` : '')
    }
  }
}

/** The start of the packet that a message is about. It is cut on purpose. */
function about(f: FieldList, b: Bytes, at: number, end: number): void {
  if (at + 20 > end) return
  const { layers, from, to } = dissect(b, b.u8(at) >> 4 === 6 ? ipv6 : ip, { layers: [], problems: [], isQuoted: true }, 0, at, end)
  f.group('About this packet', at, end - at, `${from ?? 'Unknown'} to ${to ?? 'unknown'}`, (inner) => {
    for (const layer of layers) if (layer.protocol !== 'data') inner.group(layer.protocol.toUpperCase(), layer.at, layer.end - layer.at, layer.info?.() ?? '', (own) => void own.all.push(...layer.fields()))
  })
}

const icmpv6Text = (type: number, code: number): string => {
  if (type === 1) return ['There is no route', 'A firewall forbids it', 'It is outside this address’s area', 'The address can’t be reached', 'Nothing listens on this port'][code] ?? 'It can’t be reached'
  return { 2: 'The packet is too large', 3: 'The packet took too many hops', 4: 'The packet has a wrong field', 128: 'Ping', 129: 'Answers a ping', 130: 'Asks who is in a group', 131: 'Joins a group', 132: 'Leaves a group', 133: 'Looks for a router', 134: 'A router says it is here', 135: 'Asks for a neighbour', 136: 'A neighbour answers', 137: 'Points to a better route', 143: 'Tells which groups it is in' }[type] ?? `Message ${type}`
}

export const icmpv6: Decoder = (b, at, end, packet) => {
  const [type, code] = [b.u8(at), b.u8(at + 1)]
  b.u16(at + 2)
  const isEcho = type === 128 || type === 129
  const hasTarget = type === 135 || type === 136
  return {
    layer: {
      protocol: 'icmpv6',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.num('icmpv6.type', 'Message', at, 1, (n) => `${icmpv6Text(n, code)} (${n})`)
          f.num('icmpv6.code', 'Reason', at + 1, 1)
          f.hex('icmpv6.checksum', 'Checksum', at + 2, 2)
          if (isEcho) {
            f.hex('icmpv6.echo.identifier', 'Number of the ping', at + 4, 2)
            f.num('icmpv6.echo.sequence_number', 'Count', at + 6, 2)
          }
          if (type === 2) f.num('icmpv6.mtu', 'Longest packet', at + 4, 4, (n) => `${n} bytes`)
          if (type >= 1 && type <= 4 && packet.isQuoted == null) return about(f, b, at + 8, end)
          if (hasTarget) f.add(type === 135 ? 'icmpv6.nd.ns.target_address' : 'icmpv6.nd.na.target_address', 'Neighbour', at + 8, 16, b.ipv6(at + 8))
          if (type === 134) {
            f.num('icmpv6.nd.ra.cur_hop_limit', 'Hops to use', at + 4, 1)
            f.num('icmpv6.nd.ra.router_lifetime', 'Router for', at + 6, 2, (s) => `${s} s`)
          }
          const options = { 133: at + 8, 134: at + 16, 135: at + 24, 136: at + 24 }[type]
          for (let i = options ?? end; i + 2 <= end; ) {
            const [kind, length] = [b.u8(i), b.u8(i + 1) * 8]
            if (length === 0) return
            if ((kind === 1 || kind === 2) && length === 8) f.add('icmpv6.opt.linkaddr', 'Hardware address', i + 2, 6, b.mac(i + 2))
            else if (kind === 3 && length === 32) f.add('icmpv6.opt.prefix', 'Addresses here start with', i + 16, 16, b.ipv6(i + 16), `${b.ipv6(i + 16)}/${b.u8(i + 2)}`)
            else if (kind === 5) f.num('icmpv6.opt.mtu', 'Longest packet', i + 4, 4, (n) => `${n} bytes`)
            else f.bytes(undefined, `Option ${kind}`, i + 2, length - 2)
            i += length
          }
        }),
      info: () => {
        const text = icmpv6Text(type, code)
        if (isEcho && b.has(at + 6, 2)) return `${text}, number ${b.u16(at + 6)}`
        return hasTarget && b.has(at + 8, 16) ? `${type === 135 ? 'Asks who has' : 'Answers for'} ${b.ipv6(at + 8)}` : text
      }
    }
  }
}

export const igmp: Decoder = (b, at, end) => {
  const type = b.u8(at)
  b.u32(at)
  const text = { 0x11: 'Asks who is in a group', 0x12: 'Joins a group', 0x16: 'Joins a group', 0x17: 'Leaves a group', 0x22: 'Tells which groups it is in' }[type] ?? `Message ${type}`
  const hasGroup = type !== 0x22 && b.has(at + 4, 4) && b.u32(at + 4) !== 0
  return {
    layer: {
      protocol: 'igmp',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.num('igmp.type', 'Message', at, 1, (n) => `${text} (${hexText(n)})`)
          f.hex('igmp.checksum', 'Checksum', at + 2, 2)
          if (type !== 0x22) return void f.add('igmp.maddr', 'Group', at + 4, 4, b.ipv4(at + 4))
          const count = b.u16(at + 6)
          for (let n = 0, i = at + 8; n < count; n++) {
            const size = 8 + 4 * b.u16(i + 2) + 4 * b.u8(i + 1)
            f.add('igmp.maddr', 'Group', i + 4, 4, b.ipv4(i + 4))
            i += size
          }
        }),
      info: () => (hasGroup ? `${text}: ${b.ipv4(at + 4)}` : text)
    }
  }
}
