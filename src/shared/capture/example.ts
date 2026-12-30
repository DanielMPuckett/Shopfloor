import { TalkScript } from './talk-script'
import { ACK, PSH, RST, SYN } from './transport'
import { arpPacket, dnsMessage, ipBytes, pcapng, textBytes, twoBytes, udpPacket, type Host, type PacketToWrite } from './write'

// ---------------------------------------------------------------------------
// A made-up capture: somebody opens a web page, and a second one that fails.
// The lesson teaches on it. All addresses and names are ones that are set
// aside for examples.
// ---------------------------------------------------------------------------

const LAPTOP: Host = { mac: '02:00:00:00:00:10', ip: '192.168.1.20' }
const ROUTER: Host = { mac: '02:00:00:00:00:01', ip: '192.168.1.1' }
const WEB: Host = { mac: ROUTER.mac, ip: '192.0.2.80' }
const SHOP: Host = { mac: ROUTER.mac, ip: '198.51.100.7' }
const START = 1_767_081_600_000_000_000n

const PAGE = `<!doctype html>\n<title>Garden</title>\n<h1>What grows in winter</h1>\n${'<p>Kale, leeks and winter lettuce stand up to frost. Sow them late in summer, and pick them until spring.</p>\n'.repeat(36)}`
const NOT_FOUND = '<h1>There is no such page</h1>'
const get = (host: string, path: string): number[] => textBytes(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\nUser-Agent: Example browser\r\nAccept: text/html\r\n\r\n`)
const answer = (status: string, body: string): number[] => textBytes(`HTTP/1.1 ${status}\r\nContent-Type: text/html\r\nContent-Length: ${body.length}\r\n\r\n${body}`)

interface Script {
  packets: PacketToWrite[]
  add: (ms: number, bytes: Uint8Array) => void
  lookUp: (id: number, name: string, address: string) => void
  talk: (port: number, server: Host) => TalkScript
  end: (script: TalkScript) => void
}

/** One computer that looks up names and talks to servers, one after the other. */
function script(self: Host): Script {
  const packets: PacketToWrite[] = []
  let time = START
  const add: Script['add'] = (ms, bytes) => void packets.push({ time: (time += BigInt(Math.round(ms * 1e6))), bytes })
  return {
    packets,
    add,
    lookUp: (id, name, address) => {
      add(3, udpPacket(self, 50000 + id, ROUTER, 53, dnsMessage(id, name)))
      add(14, udpPacket(ROUTER, 53, self, 50000 + id, dnsMessage(id, name, { answer: ipBytes(address) })))
    },
    talk: (port, server) => new TalkScript(self, port, server, 80, (time += 2_000_000n)),
    end: (talk) => {
      packets.push(...talk.packets)
      ;({ time } = talk)
    }
  }
}

export function examplePackets(): PacketToWrite[] {
  const { packets, add, lookUp, talk, end } = script(LAPTOP)

  add(0, arpPacket(1, LAPTOP, ROUTER))
  add(1, arpPacket(2, ROUTER, LAPTOP))
  lookUp(1, 'garden.example', WEB.ip)
  end(talk(51000, WEB).open().wait(1).say(0, get('garden.example', '/winter')).wait(35).say(1, answer('200 OK', PAGE)).wait(8).say(0, get('garden.example', '/icon.png')).wait(12).say(1, answer('404 Not Found', NOT_FOUND)).wait(400).close())
  // One packet of this page gets lost, and is sent again
  const second = talk(51001, WEB).open().wait(1).say(0, get('garden.example', '/spring')).wait(30)
  const bytes = answer('200 OK', PAGE.replace('winter', 'spring'))
  const from = second.seq[1]
  second.packet(1, ACK, { content: bytes.slice(0, 1400) }).wait(0.2).packet(1, ACK, { content: bytes.slice(1400, 2800), isLost: true }).wait(0.2)
  second.packet(1, ACK | PSH, { content: bytes.slice(2800) }).wait(10)
  const all = second.seq[1]
  second.seq[1] = from + 1400
  for (let n = 0; n < 4; n++) second.packet(0, ACK).wait(n === 3 ? 10 : 0.2)
  second.packet(1, ACK, { content: bytes.slice(1400, 2800) }).wait(10)
  second.seq[1] = all
  end(second.packet(0, ACK).wait(300).close())
  // Nothing listens at the shop
  lookUp(2, 'shop.example', SHOP.ip)
  for (const [n, wait] of [500, 500, 500].entries()) end(talk(51002 + n, SHOP).packet(0, SYN, { options: [2, 4, ...twoBytes(1460)] }).wait(25).packet(1, RST | ACK).wait(wait))
  return packets
}
export const EXAMPLE_NAME = 'garden-and-shop.pcapng'
export const exampleCapture = (): Uint8Array => pcapng(examplePackets(), [{ linkType: 1, name: 'Wi-Fi' }])

const STATION: Host = { mac: '02:00:00:00:00:30', ip: '192.168.1.30' }

/** What the light of the sample project sends: it asks a web page how long the day is, and nothing goes wrong. */
export function stationCapture(): Uint8Array {
  const { packets, add, lookUp, talk, end } = script(STATION)
  add(0, arpPacket(1, STATION, ROUTER))
  add(1, arpPacket(2, ROUTER, STATION))
  lookUp(1, 'garden.example', WEB.ip)
  end(talk(51000, WEB).open().wait(1).say(0, get('garden.example', '/daylight')).wait(35).say(1, answer('200 OK', '<p>The sun sets at 16:12</p>')).wait(20).close())
  return pcapng(packets, [{ linkType: 1, name: 'Wi-Fi' }])
}
