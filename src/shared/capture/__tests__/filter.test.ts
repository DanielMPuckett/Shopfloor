import { describe, expect, it } from 'vitest'
import { exampleCapture } from '../example'
import { complete, expressionFor, FilterError, packetTest, readFilter } from '../filter'
import { filterField } from '../filter-fields'
import { rowOf, showPacket } from '../read-packet'
import { indexOf } from '../testing'
import type { Field } from '../decode'

const index = indexOf(exampleCapture())
const all = Array.from({ length: index.packets.size }, (_, i) => rowOf(index, i))
const find = (text: string): number[] => {
  const test = readFilter(text)
  if (test == null) return all.map((r) => r.no)
  const fits = packetTest(index, test)
  return all.filter((r) => fits(r.no - 1)).map((r) => r.no)
}
const where = (fits: (row: (typeof all)[number]) => boolean): number[] => all.filter(fits).map((r) => r.no)
const mistake = (text: string): FilterError => {
  try {
    readFilter(text)
  } catch (err) {
    if (err instanceof FilterError) return err
  }
  throw new Error(`"${text}" has no mistake`)
}

describe('simple words', () => {
  it('find an address, a network, a protocol or a port', () => {
    expect(find('')).toHaveLength(all.length)
    expect(find('198.51.100.7')).toEqual(where((r) => `${r.from} ${r.to} ${r.info}`.includes('198.51.100.7')))
    expect(find('198.51.100.0/24')).toEqual(where((r) => `${r.from} ${r.to}`.includes('198.51.100.7')))
    expect(find('198.51.')).toEqual(find('198.51.100.0/24'))
    expect(find('DNS')).toEqual(where((r) => r.protocol === 'DNS'))
    expect(find('tcp')).toEqual(where((r) => r.protocol === 'TCP' || r.protocol === 'HTTP'))
    expect(find('port 53')).toEqual(find('dns'))
    expect(find(':53')).toEqual(find('dns'))
    expect(find('198.51.100.7:80').length).toBeGreaterThan(0)
  })

  it('find text that is shown, or that is in the bytes', () => {
    expect(find('refuses')).toEqual(where((r) => r.info.includes('Refuses')))
    expect(find('"example browser"').length).toBeGreaterThan(0)
    expect(find('404')).toEqual(where((r) => r.info.includes('404')))
    expect(find('no such thing here')).toEqual([])
  })

  it('all have to fit, and can leave packets out', () => {
    expect(find('garden.example dns')).toEqual(where((r) => r.protocol === 'DNS' && r.info.includes('garden.example')))
    expect(find('-dns -tcp')).toEqual(where((r) => r.protocol === 'ARP'))
  })
})

describe('expressions', () => {
  it('compare fields', () => {
    expect(find('tcp.flags.syn == 1 && tcp.flags.ack == 0')).toEqual(where((r) => r.info.includes('Opens a connection')))
    expect(find('tcp.port in {53, 70..90}')).toEqual(find('tcp'))
    expect(find('ip.addr == 192.0.2.0/24 and not http')).toEqual(where((r) => /^192\.0\.2\./.test(r.from + ' ' + r.to) || /^192\.0\.2\./.test(r.to)).filter((n) => all[n - 1].protocol !== 'HTTP'))
    expect(find('http.response.code >= 400')).toEqual(where((r) => r.info.includes('404')))
    expect(find('http.host matches "^GARDEN"')).toEqual(find('http.request'))
    expect(find('dns or (arp && frame.number < 3)')).toEqual(where((r) => r.protocol === 'DNS' || r.protocol === 'ARP'))
    expect(find('tcp.analysis.retransmission')).toEqual(where((r) => r.notes.includes('repeated')))
    expect(find('ip.src != 192.168.1.20')).toEqual(where((r) => r.protocol !== 'ARP' && r.from !== '192.168.1.20'))
  })

  it('say what is wrong, and where', () => {
    for (const [text, reason, at] of [
      ['ip.adr == 1.2.3.4', 'Shopfloor doesn’t know a field “ip.adr”. Did you mean ip.addr?', 0],
      ['tcp.port == http', '“http” is not a number, and tcp.port is compared with one.', 12],
      ['ip.addr == 1.2.3', '“1.2.3” is not an address, and ip.addr is compared with one.', 11],
      ['ip.addr > 1.2.3.4', '“>” doesn’t work with ip.addr. Use == or !=.', 10],
      ['tcp.port ==', 'A value to compare tcp.port with is missing.', 9],
      ['(dns or arp', 'This bracket is never closed.', 0],
      ['dns && ', 'The expression stops too early. A field such as ip.addr or a protocol comes next.', 7],
      ['tcp.port == 80 dns', '“dns” doesn’t fit here. Put “and” or “or” before it.', 15],
      ['http.host == "abc', 'The text that starts here has no closing quote.', 13],
      ['http.host matches "("', '“(” is not a pattern that can be searched for.', 18],
      ['tcp == 80', '“tcp” is a protocol. To compare something of it, name the field, such as tcp.ack_raw.', 0]
    ] as const) {
      const err = mistake(text)
      expect([text, err.message, err.at]).toEqual([text, reason, at])
    }
  })

  it('know every field that Shopfloor reads, and find the packet by each of them', () => {
    const check = (no: number, fields: readonly Field[]): void => {
      for (const f of fields) {
        if (f.id != null) {
          expect([f.id, filterField(f.id)?.kind != null]).toEqual([f.id, true])
          const expression = expressionFor(f)
          if (expression != null) expect([expression, packetTest(index, readFilter(expression) ?? { quick: () => false, full: () => false })(no - 1)]).toEqual([expression, true])
        }
        check(no, f.inside ?? [])
      }
    }
    for (const { no } of all) for (const layer of showPacket(index, no - 1).layers) check(no, layer.fields)
  })
})

describe('completion', () => {
  const names = (text: string, cursor = text.length): string[] => complete(text, cursor).all.map((s) => s.text)
  it('offers what the word at the cursor could become', () => {
    expect(names('tcp.flags.s')).toEqual(['tcp.flags.syn'])
    expect(names('dn')[0]).toBe('dns')
    expect(names('dns and ip.ad')).toEqual(['ip.addr'])
    expect(complete('ip.ad == 1', 5)).toMatchObject({ from: 0, to: 5 })
    expect(names('tcp.port ')).toEqual(['==', '!=', '>', '<', 'in'])
    expect(names('http.host ')).toContain('contains')
  })
  it('stays away from values and quotes', () => {
    expect(names('tcp.port == 4')).toEqual([])
    expect(names('http.host == "dns')).toEqual([])
    expect(names('')).toEqual([])
  })
})
