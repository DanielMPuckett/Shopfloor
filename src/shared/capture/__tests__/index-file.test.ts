import { describe, expect, it } from 'vitest'
import { PROTOCOLS } from '../protocols'
import { exampleCapture } from '../example'
import type { CaptureIndex } from '../index-file'
import { rowOf, showPacket, type ShownPacket } from '../read-packet'
import { TalkScript } from '../talk-script'
import { NOTES } from '../tcp-notes'
import { ACK, PSH } from '../transport'
import { dnsMessage, ipPacket, pcapng, textBytes, twoBytes, udpPacket, type Host } from '../write'
import { indexOf } from '../testing'

const A: Host = { mac: '02:00:00:00:00:0a', ip: '192.0.2.1' }
const B: Host = { mac: '02:00:00:00:00:0b', ip: '192.0.2.2' }
const TIME = 1_767_081_600_000_000_000n
const talk = (port = 80): TalkScript => new TalkScript(A, 40000, B, port, TIME)
const rows = (index: CaptureIndex): string[] => Array.from({ length: index.packets.size }, (_, i) => rowOf(index, i)).map((r) => `${r.no} ${r.protocol} ${r.info}`)
const fields = (packet: ShownPacket, id: string): unknown[] => {
  const all: unknown[] = []
  const walk = (list: ShownPacket['layers'][number]['fields']): void => list.forEach((f) => {
    if (f.id === id) all.push(f.value)
    walk(f.inside ?? [])
  })
  packet.layers.forEach((l) => walk(l.fields))
  return all
}

describe('a capture', () => {
  // Wireshark 4.2 gives the same protocols, connections and notes for this one
  it('reads the example of the lesson', () => {
    const index = indexOf(exampleCapture())
    const all = rows(index)
    expect(all).toHaveLength(44)
    expect(all[3]).toBe('4 DNS garden.example (A) is 192.0.2.80')
    expect(all.slice(9, 12)).toEqual(['10 TCP Part of what packet 12 completes', '11 TCP Part of what packet 12 completes', '12 HTTP Answers 200 OK, text/html'])
    expect(all[31]).toBe('32 HTTP Sent again, because the other side asked. Answers 200 OK, text/html')
    expect(all[39]).toBe('40 TCP Refuses the connection')
    expect(index.talks.filter((t) => t.kind === 'tcp').map((t) => [PROTOCOLS[t.protocol].name, t.packets, t.opened, t.ended ?? null])).toEqual([['HTTP', 16, 'open', 'closed'], ['HTTP', 16, 'open', 'closed'], ...Array(3).fill(['TCP', 2, 'refused', null])])
  })
  it('puts a message together from its packets, also when they came in another order', () => {
    const body = 'x'.repeat(3000)
    const script = talk().open().say(0, textBytes('GET /a HTTP/1.1\r\nHost: b\r\n\r\n')).say(1, textBytes(`HTTP/1.1 200 OK\r\nContent-Length: 3000\r\n\r\n${body}`))
    const swapped = [...script.packets]
    ;[swapped[6], swapped[7]] = [{ ...swapped[7], time: swapped[6].time }, { ...swapped[6], time: swapped[7].time }]
    const index = indexOf(swapped)
    const last = showPacket(index, 7)
    expect(last.sources[1].title).toBe('Put together from packets 6, 8, 7')
    expect(fields(last, 'http.file_data')).toEqual(['3000 bytes'])
    expect(last.sources[1].bytes).toHaveLength(41 + 3000)
  })
  it('finds several messages in one packet, and one without a length at the end of the connection', () => {
    const pings = talk(1883).open().say(0, [0xc0, 0, 0xc0, 0, 0xe0, 0])
    expect(rows(indexOf(pings.packets))[3]).toBe('4 MQTT Ping. Ping. Disconnect')
    const endless = talk().open().say(0, textBytes('GET / HTTP/1.0\r\n\r\n')).say(1, textBytes('HTTP/1.0 200 OK\r\n\r\nall there is')).close()
    const index = indexOf(endless.packets)
    const at = rows(index).findIndex((r) => r.includes('200 OK'))
    expect(fields(showPacket(index, at), 'http.file_data')).toEqual(['12 bytes'])
  })
  it('reads the length of pieces that a server makes up as it goes', () => {
    const script = talk().open().say(0, textBytes('GET / HTTP/1.1\r\n\r\n')).say(1, textBytes('HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhel')).say(1, textBytes('lo\r\n0\r\n\r\nHTTP/1.1 204 No Content\r\n\r\n'))
    expect(rows(indexOf(script.packets)).filter((r) => r.includes('Answers'))).toEqual(['8 HTTP Answers 200 OK. Answers 204 No Content'])
  })
  it('joins a packet that was split on its way', () => {
    const whole = [...udpPacket(A, 40000, B, 53, dnsMessage(7, 'split.example')).subarray(34)]
    const id = 99
    const [first, second] = [ipPacket(A, B, 17, whole.slice(0, 24), { id, split: 0x2000 }), ipPacket(A, B, 17, whole.slice(24), { id, split: 3 })]
    const index = indexOf([{ bytes: second, time: TIME }, { bytes: first, time: TIME }])
    expect(rows(index)).toEqual(['1 IPv4 Part of what packet 2 completes', '2 DNS Looks up split.example (A)'])
    expect(showPacket(index, 1).sources[1].title).toBe('Put together from packets 2, 1')
  })
  it('starts another connection when the same ports are used again', () => {
    const [one, two] = [talk().open().close(), talk().open()]
    two.packets.length = 0
    two.seq = [90_000, 95_000]
    two.time += 60_000_000_000n
    const index = indexOf([...one.packets, ...two.open().packets])
    expect(index.talks.map((t) => t.packets)).toEqual([6, 3])
    expect(rowOf(index, 6).notes).toEqual(['ports-again'])
  })
  it('shows what it doesn’t know as bytes, and says when a packet was cut or has a note', () => {
    const odd = udpPacket(A, 40000, B, 40001, [1, 2, 3])
    const index = indexOf([
      { bytes: odd, time: TIME, comment: 'What is this?' },
      { bytes: udpPacket(A, 40000, B, 53, dnsMessage(1, 'long.example')).subarray(0, 50), fullLength: 72, time: TIME }
    ])
    const [one, two] = [showPacket(index, 0), showPacket(index, 1)]
    expect(one).toMatchObject({ protocol: 'UDP', info: 'Sends 3 bytes', comments: ['What is this?'], problems: [], at: String(TIME) })
    expect(one.layers.at(-1)).toMatchObject({ protocol: 'data', name: 'Data' })
    expect(two.problems).toEqual(['Only 50 of its 72 bytes were recorded.'])
  })
})

describe('notes about a connection', () => {
  const notes = (script: TalkScript): string[][] => {
    const index = indexOf(script.packets)
    return script.packets.map((_, i) => rowOf(index, i).notes)
  }
  it('tell apart what is sent again, too late, or was never seen', () => {
    const script = talk().open()
    const content = textBytes('0123456789')
    script.packet(0, ACK, { content, isLost: true }).wait(1).packet(0, ACK, { content })
    const from = script.seq[0] - 20
    script.wait(1).packet(0, ACK, { content, seq: from }).wait(300).packet(0, ACK, { content, seq: from + 10 }).wait(1).packet(1, ACK).wait(300).packet(0, ACK, { content, seq: from + 10 })
    expect(notes(script).slice(3)).toEqual([['gap'], ['late'], ['repeated'], [], ['repeated-needlessly']])
  })
  it('see a side that has no room, and one that only asks whether the other is there', () => {
    const script = talk().open().packet(0, ACK | PSH, { content: textBytes('abc') }).wait(5).packet(1, ACK, { window: 0 }).wait(5)
    script.packet(0, ACK, { content: textBytes('d') }).wait(5)
    script.seq[0]--
    script.packet(1, ACK, { window: 0 }).wait(5).packet(1, ACK).wait(9000).packet(0, ACK, { seq: script.seq[0] - 1 }).wait(5).packet(1, ACK)
    expect(notes(script).slice(4)).toEqual([['no-room'], ['room-asked'], ['no-room', 'room-answer'], ['room-again'], ['still-there'], ['still-there-answer']])
  })
  it('have a name of their own each', () => expect(new Set(NOTES.map((n) => n.filter)).size).toBe(NOTES.length))
})

describe('packets of strangers', () => {
  it('never stop it, however damaged they are', () => {
    // The same numbers each time, so that a failure can be found again
    let seed = 20261230
    const random = (below: number): number => {
      seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0
      return ((seed >>> 0) % below)
    }
    const [mail, tls, quiet] = [talk(25).open().say(1, textBytes('220 mail\r\n')).say(0, textBytes('EHLO me\r\n')), talk(443).open().say(0, [22, 3, 1, 0, 49, 1, 0, 0, 45, 3, 3, ...Array<number>(32).fill(7), 0, 0, 2, 0x13, 1, 1, 0, 0, 4, 0, 16, 0, 0]), talk(22).open().say(0, textBytes('SSH-2.0-x\r\n')).say(1, [0, 0, 0, 12, 10, 20, ...Array<number>(10).fill(0)])]
    const single = [[53, dnsMessage(1, 'a.example', { answer: [192, 0, 2, 1] })], [67, [1, 1, 6, 0, ...Array<number>(232).fill(0), 99, 130, 83, 99, 53, 1, 1, 255]], [161, [48, 38, 2, 1, 1, 4, 6, 112, 117, 98, 108, 105, 99, 160, 25, 2, 1, 1, 2, 1, 0, 2, 1, 0, 48, 14, 48, 12, 6, 8, 43, 6, 1, 2, 1, 1, 5, 0, 5, 0]], [5683, [0x41, 1, 0, 1, 9, 0xb4, ...textBytes('temp')]], [443, [0xc3, 0, 0, 0, 1, 2, 1, 2, 2, 3, 4, ...Array<number>(20).fill(9)]], [123, [0x23, ...Array<number>(47).fill(1)]], [546, [1, 0, 0, 1, 0, 3, 0, 12, ...Array<number>(12).fill(0)]], [69, [0, 1, ...textBytes('boot\0octet\0')]], [514, textBytes('<13>hello')], [1900, textBytes('NOTIFY * HTTP/1.1\r\n\r\n')]] as const
    const devices = [talk(1883).open().say(0, [0x10, 14, 0, 4, ...textBytes('MQTT'), 4, 2, 0, 60, 0, 2, 97, 98]), talk(502).open().say(0, [0, 1, 0, 0, 0, 6, 1, 3, 0, 0, 0, 2]).say(1, [0, 1, 0, 0, 0, 7, 1, 3, 4, 0, 1, 0, 2])]
    const packets = [mail, tls, quiet, ...devices].flatMap((t) => t.packets).concat(single.map(([port, content]) => ({ bytes: udpPacket(A, 40000, B, port, content), time: TIME })))
    const originals = [exampleCapture(), pcapng(packets), pcapng(packets.map((p) => ({ ...p, bytes: new Uint8Array([...p.bytes.subarray(0, 14), 0x60, 0, 0, 0, ...twoBytes(p.bytes.length), 17, 64, ...p.bytes]) })))]
    for (let round = 0; round < 1500; round++) {
      const bytes = originals[round % originals.length].slice(0, round % 5 === 0 ? 200 + random(4000) : undefined)
      for (let n = 1 + random(24); n > 0; n--) bytes[150 + random(bytes.length - 150)] = random(3) === 0 ? 255 : random(256)
      const index = indexOf(bytes)
      for (let i = 0; i < index.packets.size; i++) showPacket(index, i)
    }
  }, 60_000)
})
