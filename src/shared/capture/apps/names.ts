import type { Bytes } from '../bytes'
import { bytesText, fieldsOf, type Decoder, type FieldList } from '../decode'
import { byLength } from './frame'

// DNS (RFC 1035 and later ones), and what uses its messages: mDNS and LLMNR.

const TYPES: Readonly<Record<number, string>> = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 13: 'HINFO', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 35: 'NAPTR', 41: 'OPT', 43: 'DS', 46: 'RRSIG', 47: 'NSEC', 48: 'DNSKEY', 50: 'NSEC3', 52: 'TLSA', 64: 'SVCB', 65: 'HTTPS', 99: 'SPF', 252: 'AXFR', 255: 'ANY', 257: 'CAA' }
const typeName = (n: number): string => TYPES[n] ?? `type ${n}`
const ANSWERS = ['Found', 'The question is damaged', 'The server failed', 'The name doesn’t exist', 'The server can’t do that', 'The server refuses']
export const dnsAnswerText = (code: number): string => ANSWERS[code] ?? `Error ${code}`

/** A name can point back to an earlier place in the message. Each jump has to go back, so it always ends. */
export function readName(b: Bytes, message: number, at: number, end: number): { name: string; next: number } {
  const labels: string[] = []
  let next = -1
  let lowest = at
  let i = at
  for (let length = 0; ; ) {
    const size = b.u8(i)
    if (i >= end) break
    if (size === 0) {
      if (next < 0) next = i + 1
      break
    }
    if (size >= 0xc0) {
      if (next < 0) next = i + 2
      const to = message + (b.u16(i) & 0x3fff)
      if (to >= lowest) return { name: `${labels.join('.')}…`, next }
      lowest = to
      i = to
      continue
    }
    if (size > 63 || (length += size + 1) > 255) return { name: `${labels.join('.')}…`, next: next < 0 ? end : next }
    labels.push(b.text(i + 1, i + 1 + size))
    i += size + 1
  }
  return { name: labels.length === 0 ? '<Root>' : labels.join('.'), next: next < 0 ? end : next }
}

interface Resource {
  name: string
  type: number
  at: number
  value: number
  length: number
}

function readResource(b: Bytes, message: number, at: number, end: number): Resource & { next: number } {
  const { name, next } = readName(b, message, at, end)
  const length = b.u16(next + 8)
  return { name, type: b.u16(next), at, value: next + 10, length, next: next + 10 + length }
}

function resourceText(b: Bytes, message: number, r: Resource): string {
  const end = r.value + r.length
  const name = (at: number): string => readName(b, message, at, end).name
  if (r.type === 1 && r.length === 4) return b.ipv4(r.value)
  if (r.type === 28 && r.length === 16) return b.ipv6(r.value)
  if ([2, 5, 12].includes(r.type)) return name(r.value)
  if (r.type === 15) return `${name(r.value + 2)}, order ${b.u16(r.value)}`
  if (r.type === 33) return `${name(r.value + 6)}, port ${b.u16(r.value + 4)}`
  if (r.type === 6) return name(r.value)
  if (r.type === 16) {
    const texts: string[] = []
    for (let i = r.value; i < end; i += b.u8(i) + 1) texts.push(b.text(i + 1, i + 1 + b.u8(i)))
    return texts.join(' ')
  }
  return bytesText(r.length)
}

function resourceField(f: FieldList, message: number, r: Resource & { next: number }): void {
  const { b } = f
  if (r.type === 41) return f.group('Extra abilities', r.at, r.next - r.at, bytesText(r.length), (inner) => void inner.num('dns.rr.udp_payload_size', 'Longest answer', r.value - 8, 2, bytesText))
  f.group(typeName(r.type), r.at, r.next - r.at, `${r.name}: ${resourceText(b, message, r)}`, (inner) => {
    inner.add('dns.resp.name', 'Name', r.at, r.value - 10 - r.at, r.name)
    inner.num('dns.resp.type', 'Kind', r.value - 10, 2, typeName)
    inner.num('dns.resp.ttl', 'Can be kept for', r.value - 6, 4, (s) => `${s} s`)
    const text = resourceText(b, message, r)
    const id = { 1: 'dns.a', 28: 'dns.aaaa', 5: 'dns.cname', 2: 'dns.ns', 12: 'dns.ptr.domain_name' }[r.type]
    if (r.type === 33) {
      inner.num('dns.srv.priority', 'Order', r.value, 2)
      inner.num('dns.srv.port', 'Port', r.value + 4, 2)
      inner.add('dns.srv.target', 'Computer', r.value + 6, r.length - 6, readName(b, message, r.value + 6, r.value + r.length).name)
    } else if (r.type === 15) {
      inner.num('dns.mx.preference', 'Order', r.value, 2)
      inner.add('dns.mx.mail_exchange', 'Mail server', r.value + 2, r.length - 2, readName(b, message, r.value + 2, r.value + r.length).name)
    } else if (r.type === 16) for (let i = r.value; i < r.value + r.length; i += b.u8(i) + 1) inner.text('dns.txt', 'Text', i + 1, b.u8(i))
    else inner.add(id, 'Value', r.value, r.length, text)
  })
}

const names =
  (protocol: 'dns' | 'mdns' | 'llmnr'): Decoder =>
  (b, start, end, packet) => {
    // Over TCP, the length comes first
    const at = packet.kind === 'tcp' ? start + 2 : start
    const flags = b.u16(at + 2)
    const counts = [4, 6, 8, 10].map((i) => b.u16(at + i))
    const isAnswer = (flags & 0x8000) !== 0
    const code = flags & 15
    return {
      layer: {
        protocol,
        at: start,
        end,
        fields: () =>
          fieldsOf(b, (f) => {
            f.hex('dns.id', 'Number of the question', at, 2)
            f.add('dns.flags.response', 'Message', at + 2, 1, isAnswer, isAnswer ? 'Answer' : 'Question')
            f.add('dns.flags.opcode', 'Task', at + 2, 1, (flags >> 11) & 15)
            if (isAnswer) f.add('dns.flags.authoritative', 'From the owner of the name', at + 2, 1, (flags & 0x400) !== 0, flags & 0x400 ? 'Yes' : 'No')
            f.add('dns.flags.truncated', 'Cut, ask again over TCP', at + 2, 1, (flags & 0x200) !== 0, flags & 0x200 ? 'Yes' : 'No')
            f.add('dns.flags.recdesired', 'Ask other servers', at + 2, 1, (flags & 0x100) !== 0, flags & 0x100 ? 'Yes' : 'No')
            if (isAnswer) f.add('dns.flags.rcode', 'Result', at + 3, 1, code, dnsAnswerText(code))
            ;['queries', 'answers', 'auth_rr', 'add_rr'].forEach((name, i) => f.num(`dns.count.${name}`, ['Questions', 'Answers', 'Servers', 'Extras'][i], at + 4 + 2 * i, 2))
            let i = at + 12
            for (let n = 0; n < counts[0]; n++) {
              const { name, next } = readName(b, at, i, end)
              const type = b.u16(next)
              const from = i
              f.group('Question', from, next + 4 - from, `${name}, ${typeName(type)}`, (inner) => {
                inner.add('dns.qry.name', 'Name', from, next - from, name)
                inner.num('dns.qry.type', 'Kind', next, 2, typeName)
              })
              i = next + 4
            }
            for (const [n, title] of ['Answers', 'Servers for the name', 'Extras'].entries()) {
              if (counts[n + 1] === 0 || i >= end) continue
              const all: Array<Resource & { next: number }> = []
              for (let k = 0; k < counts[n + 1] && i < end; k++) {
                const r = readResource(b, at, i, end)
                all.push(r)
                i = r.next
              }
              f.group(title, all[0].at, i - all[0].at, all.length, (inner) => all.forEach((r) => resourceField(inner, at, r)))
            }
          }),
        info: () => {
          let i = at + 12
          let asked = ''
          if (counts[0] > 0) {
            const { name, next } = readName(b, at, i, end)
            asked = `${name} (${typeName(b.u16(next))})`
            i = next + 4
            for (let n = 1; n < counts[0]; n++) i = readName(b, at, i, end).next + 4
          }
          if (!isAnswer) return `Looks up ${asked}`
          if (code !== 0) return `${asked}: ${dnsAnswerText(code).toLowerCase()}`
          const found: string[] = []
          for (let n = 0; n < counts[1] && n < 4 && i < end; n++) {
            const r = readResource(b, at, i, end)
            if (asked === '') asked = r.name
            found.push(resourceText(b, at, r))
            i = r.next
          }
          return found.length === 0 ? `${asked}: no answer of this kind` : `${asked} is ${found.join(', ')}${counts[1] > 4 ? ' and more' : ''}`
        }
      }
    }
  }
export const dns = names('dns')
export const mdns = names('mdns')
export const llmnr = names('llmnr')
export const dnsFramer = byLength((b) => b.u16(0) + 2)

/** Whether it can be a question or answer: the task is known, and there aren't more entries than fit. */
export const looksLikeDns = (b: Bytes, at: number, end: number): boolean => end - at >= 12 && ((b.u16(at + 2) >> 11) & 15) <= 6 && b.u16(at + 4) <= 32 && b.u16(at + 4) + b.u16(at + 6) + b.u16(at + 8) + b.u16(at + 10) > 0
