import type { Bytes } from './bytes'
import type { Decoder } from './decode'
import { dhcp, dhcpv6, ntp } from './apps/addresses'
import { coap, looksLikeMqtt, modbus, modbusFramer, mqtt, mqttFramer, snmp } from './apps/devices'
import type { Framer, TalkState } from './apps/frame'
import { dns, dnsFramer, llmnr, looksLikeDns, mdns } from './apps/names'
import { ftp, imap, looksLikeSsh, pop, smtp, ssh, sshFramer, syslog, telnet, tftp } from './apps/talk'
import { looksLikeQuic, looksLikeTls, quic, tls, tlsFramer } from './apps/tls'
import { httpFramer, looksLikeHttp, ssdp, web, websocket, websocketFramer } from './apps/web'

/** Every protocol Shopfloor knows, in the order of the numbers that an index keeps. Add new ones at the end. */
export const PROTOCOLS = [
  { id: 'data', name: 'Data', about: 'Bytes that Shopfloor can’t read' },
  { id: 'eth', name: 'Ethernet', about: 'From one card to the next' },
  { id: 'vlan', name: 'VLAN', about: 'A network inside a network' },
  { id: 'llc', name: 'LLC', about: 'An older way to say what an Ethernet packet carries' },
  { id: 'stp', name: 'STP', about: 'Switches agree on their paths' },
  { id: 'lldp', name: 'LLDP', about: 'Devices tell their neighbours what they are' },
  { id: 'sll', name: 'Linux', about: 'Recorded from all cards at once' },
  { id: 'null', name: 'Loopback', about: 'A computer that talks to itself' },
  { id: 'loop', name: 'Loopback', about: 'A computer that talks to itself' },
  { id: 'arp', name: 'ARP', about: 'Finds the card that has an address' },
  { id: 'ip', name: 'IPv4', about: 'From one address to another' },
  { id: 'ipv6', name: 'IPv6', about: 'From one address to another' },
  { id: 'icmp', name: 'ICMP', about: 'Pings and errors' },
  { id: 'icmpv6', name: 'ICMPv6', about: 'Pings, errors and neighbours' },
  { id: 'igmp', name: 'IGMP', about: 'Joins and leaves groups' },
  { id: 'gre', name: 'GRE', about: 'A tunnel' },
  { id: 'tcp', name: 'TCP', about: 'A connection where nothing gets lost' },
  { id: 'udp', name: 'UDP', about: 'Single messages that can get lost' },
  { id: 'dns', name: 'DNS', about: 'Finds the address of a name' },
  { id: 'mdns', name: 'mDNS', about: 'Finds names on the local network' },
  { id: 'llmnr', name: 'LLMNR', about: 'Finds names on the local network' },
  { id: 'dhcp', name: 'DHCP', about: 'Gives a computer its address' },
  { id: 'dhcpv6', name: 'DHCPv6', about: 'Gives a computer its address' },
  { id: 'ntp', name: 'NTP', about: 'Sets the clock' },
  { id: 'http', name: 'HTTP', about: 'Web pages and other files' },
  { id: 'ssdp', name: 'SSDP', about: 'Finds devices on the local network' },
  { id: 'websocket', name: 'WebSocket', about: 'Messages both ways between a page and its server' },
  { id: 'tls', name: 'TLS', about: 'Encrypts a connection' },
  { id: 'quic', name: 'QUIC', about: 'An encrypted connection over UDP' },
  { id: 'mqtt', name: 'MQTT', about: 'Messages of sensors and devices' },
  { id: 'coap', name: 'CoAP', about: 'Questions to small devices' },
  { id: 'mbtcp', name: 'Modbus', about: 'Values of machines' },
  { id: 'snmp', name: 'SNMP', about: 'State of network devices' },
  { id: 'ssh', name: 'SSH', about: 'An encrypted terminal' },
  { id: 'telnet', name: 'Telnet', about: 'A terminal without encryption' },
  { id: 'ftp', name: 'FTP', about: 'Moves files without encryption' },
  { id: 'smtp', name: 'SMTP', about: 'Sends mail' },
  { id: 'pop', name: 'POP', about: 'Collects mail' },
  { id: 'imap', name: 'IMAP', about: 'Reads mail on its server' },
  { id: 'tftp', name: 'TFTP', about: 'Moves small files' },
  { id: 'syslog', name: 'Syslog', about: 'Lines of a log' }
] as const
export type ProtocolId = (typeof PROTOCOLS)[number]['id']
const NUMBERS = new Map<string, number>(PROTOCOLS.map(({ id }, n) => [id, n]))
export const numberOf = (id: string): number => NUMBERS.get(id) ?? 0

/** What runs on top of TCP or UDP. */
export interface App {
  id: ProtocolId
  decode: Decoder
  /** Finds the messages in what one side sends. Without it, each packet is a message. */
  framer?: (state: TalkState) => Framer
  tcp?: readonly number[]
  udp?: readonly number[]
  /** Whether these bytes can be its first message. */
  looks?: (b: Bytes, at: number, end: number) => boolean
  /** It is so easy to tell that it is found on any port. */
  anywhere?: true
}

export const APPS: readonly App[] = [
  { id: 'dns', decode: dns, framer: dnsFramer, tcp: [53], udp: [53], looks: (b, at, end) => looksLikeDns(b, at, end) || looksLikeDns(b, at + 2, end) },
  { id: 'mdns', decode: mdns, udp: [5353], looks: looksLikeDns },
  { id: 'llmnr', decode: llmnr, udp: [5355], looks: looksLikeDns },
  { id: 'dhcp', decode: dhcp, udp: [67, 68] },
  { id: 'dhcpv6', decode: dhcpv6, udp: [546, 547] },
  { id: 'ntp', decode: ntp, udp: [123] },
  { id: 'http', decode: web, framer: httpFramer, tcp: [80, 8080, 8000, 3000, 3128, 5000, 8008, 8888], looks: looksLikeHttp, anywhere: true },
  { id: 'ssdp', decode: ssdp, udp: [1900], looks: looksLikeHttp },
  { id: 'websocket', decode: websocket, framer: websocketFramer },
  { id: 'tls', decode: tls, framer: tlsFramer, tcp: [443, 465, 636, 853, 989, 990, 993, 995, 8443, 8883], looks: looksLikeTls, anywhere: true },
  { id: 'quic', decode: quic, udp: [443], looks: looksLikeQuic, anywhere: true },
  { id: 'mqtt', decode: mqtt, framer: mqttFramer, tcp: [1883], anywhere: true, looks: looksLikeMqtt },
  { id: 'coap', decode: coap, udp: [5683], looks: (b, at, end) => end - at >= 4 && b.u8(at) >> 6 === 1 && (b.u8(at) & 15) <= 8 },
  { id: 'mbtcp', decode: modbus, framer: modbusFramer, tcp: [502] },
  { id: 'snmp', decode: snmp, udp: [161, 162], looks: (b, at) => b.u8(at) === 0x30 },
  { id: 'ssh', decode: ssh, framer: sshFramer, tcp: [22], looks: looksLikeSsh, anywhere: true },
  { id: 'telnet', decode: telnet, tcp: [23] },
  { id: 'ftp', decode: ftp, tcp: [21] },
  { id: 'smtp', decode: smtp, tcp: [25, 587] },
  { id: 'pop', decode: pop, tcp: [110] },
  { id: 'imap', decode: imap, tcp: [143] },
  { id: 'tftp', decode: tftp, udp: [69], looks: (b, at) => b.u16(at) >= 1 && b.u16(at) <= 6 },
  { id: 'syslog', decode: syslog, udp: [514] }
]
export const appOf = (id: string): App | undefined => APPS.find((a) => a.id === id)

/** Which one it is: by the port first, then by its look. */
export function findApp(kind: 'tcp' | 'udp', ports: readonly number[], b: Bytes, at: number, end: number): App | undefined {
  const looks = (app: App): boolean => {
    try {
      return app.looks?.(b, at, end) ?? true
    } catch {
      return false
    }
  }
  for (const port of [...ports].sort((x, y) => x - y)) {
    const app = APPS.find((a) => a[kind]?.includes(port) === true)
    // A few bytes are too little to tell. Its framer finds out
    if (app != null && (looks(app) || (kind === 'tcp' && end - at < 16))) return app
  }
  return APPS.find((a) => a.anywhere === true && a[kind] != null && looks(a))
}
