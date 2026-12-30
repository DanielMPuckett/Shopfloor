import { describe, expect, it } from 'vitest'
import { TalkScript } from '../talk-script'
import { dnsMessage, ipBytes, textBytes, udpPacket, type Host } from '../write'
import { showPacket, type ShownPacket } from '../read-packet'
import { indexOf } from '../testing'

const A: Host = { mac: '02:00:00:00:00:0a', ip: '192.0.2.1' }
const B: Host = { mac: '02:00:00:00:00:0b', ip: '192.0.2.2' }
const values = (packet: ShownPacket): Record<string, unknown> => {
  const all: Record<string, unknown> = {}
  const walk = (list: ShownPacket['layers'][number]['fields']): void => list.forEach((f) => {
    if (f.id != null) all[f.id] ??= f.value
    walk(f.inside ?? [])
  })
  packet.layers.forEach((l) => walk(l.fields))
  return all
}
const udp = (port: number, content: readonly number[], isAnswer = false): ShownPacket => showPacket(indexOf([{ bytes: isAnswer ? udpPacket(B, port, A, 40000, content) : udpPacket(A, 40000, B, port, content), time: 0n }]), 0)
const tcp = (port: number, content: readonly number[], side: 0 | 1 = 0): ShownPacket => showPacket(indexOf(new TalkScript(A, 40000, B, port, 0n).open().say(side, content).packets), 3)

// The same bytes in Wireshark 4.2 give the same values. The whole comparison is described in docs/adr/ADR-025
describe('each protocol', () => {
  it.each<[string, ShownPacket, string, Record<string, unknown>]>([
    ['DNS', udp(53, dnsMessage(9, 'a.example', { code: 3, answer: null }), true), 'a.example (A): the name doesn’t exist', { 'dns.id': 9, 'dns.flags.rcode': 3 }],
    ['DNS', tcp(53, [0, 27, ...dnsMessage(9, 'a.example')]), 'Looks up a.example (A)', { 'dns.qry.name': 'a.example' }],
    ['mDNS', udp(5353, dnsMessage(0, 'lamp.local', { answer: ipBytes('192.0.2.9') })), 'lamp.local (A) is 192.0.2.9', { 'dns.a': '192.0.2.9' }],
    ['DHCP', udp(67, [1, 1, 6, 0, 0, 0, 0, 5, ...Array<number>(228).fill(0), 99, 130, 83, 99, 53, 1, 3, 50, 4, 192, 0, 2, 44, 255]), 'Asks to use 192.0.2.44', { 'dhcp.id': 5, 'dhcp.option.dhcp': 3 }],
    ['NTP', udp(123, [0x24, 2, 6, 0, ...Array<number>(36).fill(0), 0xec, 0xff, 0x27, 0, 0x80, 0, 0, 0], true), 'Tells the time: 2025-12-31T04:37:20.500Z', { 'ntp.stratum': 2 }],
    ['CoAP', udp(5683, [0x41, 1, 0, 1, 9, 0xb4, ...textBytes('temp')]), 'GET /temp', { 'coap.mid': 1, 'coap.opt.uri_path': 'temp' }],
    ['SNMP', udp(161, [48, 38, 2, 1, 1, 4, 6, ...textBytes('public'), 160, 25, 2, 1, 1, 2, 1, 0, 2, 1, 0, 48, 14, 48, 12, 6, 8, 43, 6, 1, 2, 1, 1, 5, 0, 5, 0]), 'Asks for 1.3.6.1.2.1.1.5.0', { 'snmp.community': 'public' }],
    ['TFTP', udp(69, [0, 1, ...textBytes('boot.img\0octet\0')]), 'Asks to read boot.img', { 'tftp.source_file': 'boot.img' }],
    ['Syslog', udp(514, textBytes('<11>disk is full')), 'Error: disk is full', { 'syslog.level': 3, 'syslog.facility': 1 }],
    ['MQTT', tcp(1883, [0x10, 14, 0, 4, ...textBytes('MQTT'), 4, 2, 0, 60, 0, 2, 97, 98]), 'Signs in as ab', { 'mqtt.kalive': 60, 'mqtt.clientid': 'ab' }],
    ['Modbus', tcp(502, [0, 1, 0, 0, 0, 3, 1, 0x83, 2], 1), 'Error: There is no such address', { 'modbus.func_code': 3, 'modbus.exception_code': 2 }],
    ['TLS', tcp(443, [21, 3, 3, 0, 2, 2, 48], 1), 'Alert: The certificate’s issuer isn’t known', { 'tls.alert_message.desc': 48 }],
    ['SSH', tcp(22, textBytes('SSH-2.0-OpenSSH_9.6\r\n')), 'Says that it is SSH-2.0-OpenSSH_9.6', { 'ssh.protocol': 'SSH-2.0-OpenSSH_9.6' }],
    ['HTTP', tcp(9999, textBytes('POST /form HTTP/1.1\r\nHost: a.example\r\n\r\n')), 'POST /form', { 'http.request.method': 'POST', 'http.host': 'a.example' }],
    ['SMTP', tcp(25, textBytes('550 No such person\r\n'), 1), 'Answers 550 No such person', { 'smtp.response.code': 550 }]
  ])('%s', (protocol, packet, info, expected) => {
    expect([packet.protocol, packet.info, packet.problems]).toEqual([protocol, info, []])
    expect(values(packet)).toMatchObject(expected)
  })
  it('hides a password in the list, and leaves it in the bytes', () => {
    const packet = tcp(21, textBytes('PASS hunter2\r\n'))
    expect(JSON.stringify([packet.info, packet.layers])).not.toContain('hunter2')
    expect(new TextDecoder().decode(packet.sources[0].bytes)).toContain('hunter2')
  })
})
