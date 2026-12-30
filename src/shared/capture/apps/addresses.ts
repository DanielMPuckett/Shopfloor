import type { Bytes } from '../bytes'
import { fieldsOf, type Decoder, type FieldList } from '../decode'

// DHCP and DHCPv6, which give a computer its address (RFC 2131, 2132 and 8415), and NTP, which gives it the time (RFC 5905).

const MESSAGES = ['', 'Discover', 'Offer', 'Request', 'Decline', 'Ack', 'Nak', 'Release', 'Inform']
const COOKIE = 0x63825363
type Show = (f: FieldList, label: string, at: number, length: number) => void
const ip = (id: string): Show => (f, label, at, length) => {
  for (let i = at; i + 4 <= at + length; i += 4) f.add(id, label, i, 4, f.b.ipv4(i))
}
const seconds = (id: string): Show => (f, label, at) => void f.num(id, label, at, 4, (s) => (s === 0xffffffff ? 'Forever' : `${s} s`))
const text = (id: string): Show => (f, label, at, length) => void f.text(id, label, at, length)
const OPTIONS: Readonly<Record<number, readonly [string, Show]>> = {
  1: ['Network mask', ip('dhcp.option.subnet_mask')], 3: ['Router', ip('dhcp.option.router')], 6: ['Name server', ip('dhcp.option.domain_name_server')], 12: ['Name of the computer', text('dhcp.option.hostname')], 15: ['Name of the network', text('dhcp.option.domain_name')],
  50: ['Address it wants', ip('dhcp.option.requested_ip_address')], 51: ['Valid for', seconds('dhcp.option.ip_address_lease_time')], 53: ['Message', (f, label, at) => void f.num('dhcp.option.dhcp', label, at, 1, (n) => MESSAGES[n] ?? String(n))],
  54: ['Server', ip('dhcp.option.dhcp_server_id')], 56: ['Error', text('dhcp.option.message')], 58: ['Ask again after', seconds('dhcp.option.renewal_time_value')], 59: ['Ask others after', seconds('dhcp.option.rebinding_time_value')], 60: ['Maker', text('dhcp.option.vendor_class_id')]
}

function* dhcpOptions(b: Bytes, at: number, end: number): Generator<{ kind: number; at: number; length: number }> {
  if (!b.has(at + 236, 4) || b.u32(at + 236) !== COOKIE) return
  for (let i = at + 240; i < end; ) {
    const kind = b.u8(i)
    if (kind === 255) return
    if (kind === 0) {
      i++
      continue
    }
    const length = b.u8(i + 1)
    yield { kind, at: i + 2, length }
    i += 2 + length
  }
}

export const dhcp: Decoder = (b, at, end) => {
  const operation = b.u8(at)
  b.part(at, at + 236)
  const given = b.ipv4(at + 16)
  return {
    layer: {
      protocol: 'dhcp',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.num('dhcp.type', 'Direction', at, 1, (n) => (n === 1 ? 'To the server' : 'From the server'))
          f.hex('dhcp.id', 'Number of the talk', at + 4, 4)
          f.num('dhcp.secs', 'Trying for', at + 8, 2, (s) => `${s} s`)
          f.add('dhcp.ip.client', 'Address it has', at + 12, 4, b.ipv4(at + 12))
          f.add('dhcp.ip.your', 'Address for it', at + 16, 4, given)
          f.add('dhcp.ip.server', 'Server to start from', at + 20, 4, b.ipv4(at + 20))
          f.add('dhcp.ip.relay', 'Passed on by', at + 24, 4, b.ipv4(at + 24))
          if (b.u8(at + 2) === 6) f.add('dhcp.hw.mac_addr', 'Hardware address', at + 28, 6, b.mac(at + 28))
          for (const o of dhcpOptions(b, at, end)) {
            const known = OPTIONS[o.kind]
            b.part(o.at, o.at + o.length)
            if (known != null && o.length > 0) known[1](f, known[0], o.at, o.length)
            else f.bytes(undefined, `Option ${o.kind}`, o.at, o.length)
          }
        }),
      info: () => {
        let kind = 0
        let wanted = ''
        for (const o of dhcpOptions(b, at, end)) {
          if (o.kind === 53) kind = b.u8(o.at)
          if (o.kind === 50 && o.length === 4) wanted = b.ipv4(o.at)
        }
        const own = b.ipv4(at + 12)
        const had = wanted !== '' ? wanted : own
        return (
          { 1: 'Asks for an address', 2: `Offers ${given}`, 3: `Asks to use ${had}`, 4: `Can’t use ${had}`, 5: given === '0.0.0.0' ? 'Confirms the settings' : `Gives ${given}`, 6: 'Refuses the address', 7: `Gives ${had} back`, 8: 'Asks for settings' }[kind] ??
          (operation === 1 ? 'Asks for an address, the old way' : 'Answers, the old way')
        )
      }
    }
  }
}

const SIX: Readonly<Record<number, readonly [label: string, info: string]>> = {
  1: ['Solicit', 'Looks for a server that gives addresses'], 2: ['Advertise', 'A server offers an address'], 3: ['Request', 'Asks for the offered address'], 4: ['Confirm', 'Asks whether its address still fits'], 5: ['Renew', 'Asks to keep its address'], 6: ['Rebind', 'Asks any server to keep its address'],
  7: ['Reply', 'The server answers'], 8: ['Release', 'Gives its address back'], 9: ['Decline', 'Can’t use the address'], 10: ['Reconfigure', 'The server has new settings'], 11: ['Information request', 'Asks for settings'], 12: ['Passed on', 'Passes a question on'], 13: ['Passed back', 'Passes an answer back']
}
export const dhcpv6: Decoder = (b, at, end) => {
  const kind = b.u8(at)
  const isRelay = kind === 12 || kind === 13
  return {
    layer: {
      protocol: 'dhcpv6',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.num('dhcpv6.msgtype', 'Message', at, 1, (n) => SIX[n]?.[0] ?? String(n))
          if (isRelay) {
            f.add('dhcpv6.linkaddr', 'Network of the client', at + 2, 16, b.ipv6(at + 2))
            f.add('dhcpv6.peeraddr', 'Client', at + 18, 16, b.ipv6(at + 18))
          } else f.hex('dhcpv6.xid', 'Number of the talk', at + 1, 3)
          sixOptions(f, at + (isRelay ? 34 : 4), end)
        }),
      info: () => SIX[kind]?.[1] ?? `Message ${kind}`
    }
  }
}
function sixOptions(f: FieldList, from: number, end: number): void {
  const { b } = f
  for (let i = from; i + 4 <= end; ) {
    const [kind, length] = [b.u16(i), b.u16(i + 2)]
    const at = i + 4
    b.part(at, at + length)
    if (kind === 3 && length >= 12) f.group('Addresses', at, length, `Set ${b.u32(at)}`, (inner) => sixOptions(inner, at + 12, at + length))
    else if (kind === 5 && length >= 24) f.add('dhcpv6.iaaddr.ip', 'Address', at, 16, b.ipv6(at))
    else if (kind === 23) for (let k = at; k + 16 <= at + length; k += 16) f.add('dhcpv6.dns_server', 'Name server', k, 16, b.ipv6(k))
    else if (kind === 8 && length === 2) f.add('dhcpv6.elapsed_time', 'Trying for', at, 2, b.u16(at) * 10, `${b.u16(at) * 10} ms`)
    else f.bytes(undefined, { 1: 'Client', 2: 'Server', 6: 'Settings it wants' }[kind] ?? `Option ${kind}`, at, length)
    i = at + length
  }
}

const MODES = ['Reserved', 'Equal, active', 'Equal, passive', 'Question', 'Answer', 'To everyone', 'Control', 'Private']
/** From seconds since 1900. */
export const ntpTime = (b: Bytes, at: number): string => {
  const [whole, part] = [b.u32(at), b.u32(at + 4)]
  if (whole === 0) return 'Not set'
  // The count starts again in 2036
  const era = whole < 0x80000000 ? 0x100000000 : 0
  return new Date((whole + era - 2_208_988_800) * 1000 + Math.floor((part / 2 ** 32) * 1000)).toISOString()
}
export const ntp: Decoder = (b, at, end) => {
  const first = b.u8(at)
  const mode = first & 7
  return {
    layer: {
      protocol: 'ntp',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.add('ntp.flags.vn', 'Version', at, 1, (first >> 3) & 7)
          f.add('ntp.flags.mode', 'Message', at, 1, mode, MODES[mode])
          if (mode > 5) return
          f.num('ntp.stratum', 'Steps from an exact clock', at + 1, 1)
          f.add('ntp.ppoll', 'Asks every', at + 2, 1, (b.u8(at + 2) << 24) >> 24, `${2 ** ((b.u8(at + 2) << 24) >> 24)} s`)
          ;['reftime', 'org', 'rec', 'xmt'].forEach((id, i) => f.add(`ntp.${id}`, ['Clock was set at', 'Question was sent at', 'Question arrived at', 'Sent at'][i], at + 16 + 8 * i, 8, ntpTime(b, at + 16 + 8 * i)))
        }),
      info: () => (mode === 3 ? 'Asks for the time' : mode === 4 ? `Tells the time: ${ntpTime(b, at + 40)}` : `About the time: ${MODES[mode].toLowerCase()}`)
    }
  }
}
