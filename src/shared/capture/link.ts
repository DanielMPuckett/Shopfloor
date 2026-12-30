import type { Bytes } from './bytes'
import { fieldsOf, hexText, type Decoder, type Step } from './decode'
import { arp, ip, ipv6 } from './network'

// How a packet starts on each kind of network, and what says which protocol follows.

export const ETHER_TYPES: Readonly<Record<number, string>> = {
  0x0800: 'IPv4', 0x0806: 'ARP', 0x8035: 'ARP, for its own address', 0x86dd: 'IPv6', 0x8100: 'VLAN', 0x88a8: 'VLAN', 0x88cc: 'LLDP', 0x8863: 'PPPoE discovery', 0x8864: 'PPPoE', 0x888e: '802.1X', 0x8847: 'MPLS', 0x0842: 'Wake-on-LAN', 0x88f7: 'PTP', 0x8892: 'PROFINET', 0x88a4: 'EtherCAT'
}
const typeText = (type: number): string => `${ETHER_TYPES[type] ?? 'Unknown'} (${hexText(type, 4)})`

const DECODERS: Readonly<Record<number, () => Decoder>> = { 0x0800: () => ip, 0x0806: () => arp, 0x8035: () => arp, 0x86dd: () => ipv6, 0x8100: () => vlan, 0x88a8: () => vlan, 0x88cc: () => lldp }
export const byEtherType = (type: number): Decoder | null => DECODERS[type]?.() ?? null

export const ethernet: Decoder = (b, at, end, packet) => {
  const type = b.u16(at + 12)
  packet.to = b.mac(at)
  packet.from = b.mac(at + 6)
  const isLength = type <= 1500
  return {
    layer: {
      protocol: 'eth',
      at,
      end: at + 14,
      fields: () =>
        fieldsOf(b, (f) => {
          f.add('eth.dst', 'To', at, 6, b.mac(at), macText(b, at))
          f.add('eth.src', 'From', at + 6, 6, b.mac(at + 6), macText(b, at + 6))
          if (isLength) f.num('eth.len', 'Length', at + 12, 2)
          else f.num('eth.type', 'Carries', at + 12, 2, typeText)
        }),
      info: () => (isLength ? 'An older kind of Ethernet packet' : `Carries ${typeText(type)}`)
    },
    next: isLength ? llc : byEtherType(type),
    to: isLength ? Math.min(end, at + 14 + type) : end
  }
}

function macText(b: Bytes, at: number): string {
  const mac = b.mac(at)
  if (mac === 'ff:ff:ff:ff:ff:ff') return `Everyone (${mac})`
  return b.u8(at) & 1 ? `${mac}, a group` : mac
}

const vlan: Decoder = (b, at) => {
  const type = b.u16(at + 2)
  return {
    layer: {
      protocol: 'vlan',
      at,
      end: at + 4,
      fields: () =>
        fieldsOf(b, (f) => {
          const tag = b.u16(at)
          f.add('vlan.priority', 'Priority', at, 1, tag >> 13)
          f.add('vlan.dei', 'May be dropped', at, 1, (tag & 0x1000) !== 0, tag & 0x1000 ? 'Yes' : 'No')
          f.add('vlan.id', 'VLAN', at, 2, tag & 0xfff)
          f.num(type <= 1500 ? 'vlan.len' : 'vlan.etype', type <= 1500 ? 'Length' : 'Carries', at + 2, 2, type <= 1500 ? undefined : typeText)
        }),
      info: () => `In VLAN ${b.u16(at) & 0xfff}`
    },
    next: type <= 1500 ? llc : byEtherType(type)
  }
}

const llc: Decoder = (b, at) => {
  const [to, from, control] = [b.u8(at), b.u8(at + 1), b.u8(at + 2)]
  const hasType = to === 0xaa && from === 0xaa && control === 3
  const type = hasType ? b.u16(at + 6) : 0
  return {
    layer: {
      protocol: 'llc',
      at,
      end: at + (hasType ? 8 : 3),
      fields: () =>
        fieldsOf(b, (f) => {
          f.hex('llc.dsap', 'To service', at, 1)
          f.hex('llc.ssap', 'From service', at + 1, 1)
          f.hex('llc.control', 'Control', at + 2, 1)
          if (!hasType) return
          f.hex('llc.oui', 'Organization', at + 3, 3)
          f.num('llc.type', 'Carries', at + 6, 2, typeText)
        })
    },
    next: hasType && b.u24(at + 3) === 0 ? byEtherType(type) : to === 0x42 ? stp : null
  }
}

const stp: Decoder = (b, at, end) => {
  const kind = b.u8(at + 3)
  const bridge = (i: number): string => `${b.u16(i)} / ${b.mac(i + 2)}`
  return {
    layer: {
      protocol: 'stp',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.num('stp.version', 'Version', at + 2, 1)
          f.hex('stp.type', 'Kind', at + 3, 1)
          if (kind === 0x80) return
          f.hex('stp.flags', 'Flags', at + 4, 1)
          f.add('stp.root.hw', 'Root switch', at + 7, 6, b.mac(at + 7), bridge(at + 5))
          f.num('stp.root.cost', 'Cost to the root', at + 13, 4)
          f.add('stp.bridge.hw', 'This switch', at + 19, 6, b.mac(at + 19), bridge(at + 17))
          f.hex('stp.port', 'Port', at + 25, 2)
        }),
      info: () => (kind === 0x80 ? 'Says that the network changed' : `A switch says that ${b.mac(at + 7)} is the root`)
    }
  }
}

const LLDP_KINDS = ['End', 'Device', 'Port', 'Valid for', 'Port description', 'System name', 'System description', 'Abilities', 'Address for management']
export const lldp: Decoder = (b, at, end) => ({
  layer: {
    protocol: 'lldp',
    at,
    end,
    fields: () =>
      fieldsOf(b, (f) => {
        for (let i = at; i + 2 <= end; ) {
          const [kind, length] = [b.u16(i) >> 9, b.u16(i) & 0x1ff]
          if (kind === 0) return
          const label = LLDP_KINDS[kind] ?? (kind === 127 ? 'Added by a maker' : `Entry ${kind}`)
          const from = i + 2
          if (kind === 3) f.num('lldp.time_to_live', label, from, 2, (s) => `${s} s`)
          else if (kind >= 4 && kind <= 6) f.text(['lldp.port.desc', 'lldp.tlv.system.name', 'lldp.tlv.system.desc'][kind - 4], label, from, length)
          else if (kind === 1 || kind === 2) {
            const how = b.u8(from)
            const isMac = (kind === 1 ? how === 4 : how === 3) && length === 7
            if (isMac) f.add(kind === 1 ? 'lldp.chassis.id.mac' : 'lldp.port.id.mac', label, from + 1, 6, b.mac(from + 1))
            else f.text(kind === 1 ? 'lldp.chassis.id' : 'lldp.port.id', label, from + 1, Math.max(0, length - 1))
          } else f.bytes(undefined, label, from, length)
          i = from + length
        }
      }),
    info: () => 'A device tells its neighbour what it is'
  }
})

const SENT = ['To this computer', 'To everyone', 'To a group', 'To somebody else', 'From this computer']
/** What Linux makes of a packet when it records from all cards at once. */
const cooked =
  (isSecond: boolean): Decoder =>
  (b, at, _end, packet) => {
    const [typeAt, kindAt, hardwareAt, sizeAt, addressAt, size] = isSecond ? [at, at + 10, at + 8, at + 11, at + 12, 20] : [at + 14, at, at + 2, at + 4, at + 6, 16]
    const type = b.u16(typeAt)
    const kind = isSecond ? b.u8(kindAt) : b.u16(kindAt)
    const length = isSecond ? b.u8(sizeAt) : b.u16(sizeAt)
    b.part(at, at + size)
    if (length === 6) packet.from = b.mac(addressAt)
    return {
      layer: {
        protocol: 'sll',
        at,
        end: at + size,
        fields: () =>
          fieldsOf(b, (f) => {
            f.add('sll.pkttype', 'Direction', kindAt, isSecond ? 1 : 2, kind, SENT[kind])
            f.num('sll.hatype', 'Kind of card', hardwareAt, 2)
            if (length === 6) f.add('sll.src.eth', 'From', addressAt, 6, b.mac(addressAt))
            f.num('sll.etype', 'Carries', typeAt, 2, typeText)
          })
      },
      next: type <= 1500 ? (type === 4 ? llc : null) : byEtherType(type)
    }
  }

/** A computer that talks to itself: only four bytes that say which kind of address follows. */
const loopback =
  (isNetworkOrder: boolean): Decoder =>
  (b, at): Step => {
    // The recording computer's own byte order. The numbers are small, so the other order gives a huge one
    const little = !isNetworkOrder && b.u32(at, true) < 0x10000
    const family = b.u32(at, little)
    return {
      layer: {
        protocol: isNetworkOrder ? 'loop' : 'null',
        at,
        end: at + 4,
        fields: () => fieldsOf(b, (f) => void f.add(isNetworkOrder ? 'loop.family' : 'null.family', 'Kind of address', at, 4, family, family === 2 ? 'IPv4' : [10, 23, 24, 28, 30].includes(family) ? 'IPv6' : undefined))
      },
      next: family === 2 ? ip : [10, 23, 24, 28, 30].includes(family) ? ipv6 : null
    }
  }

const bare: Decoder = (b, at, end, packet) => (b.u8(at) >> 4 === 6 ? ipv6 : ip)(b, at, end, packet)

const LINKS: Readonly<Record<number, Decoder>> = { 0: loopback(false), 1: ethernet, 12: bare, 14: bare, 101: bare, 108: loopback(true), 113: cooked(false), 228: ip, 229: ipv6, 276: cooked(true) }
/** Null for a kind of network that Shopfloor can't read, such as a USB cable. */
export const byLinkType = (linkType: number): Decoder | null => LINKS[linkType] ?? null
