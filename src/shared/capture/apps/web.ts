import { Bytes } from '../bytes'
import { bytesText, fieldsOf, type Decoder } from '../decode'
import { NotAMessage, byLength, type Framer, type TalkState } from './frame'

// HTTP/1 (RFC 9110 and 9112), its cousin SSDP, and WebSocket (RFC 6455).

const FIRST_LINE = /^(?:[A-Z][A-Z_-]{2,20} .+ (?:HTTP|RTSP)\/\d|HTTP\/\d\.\d \d{3})/
export const looksLikeHttp = (b: Bytes, at: number, end: number): boolean => FIRST_LINE.test(b.ascii(at, Math.min(end, at + 2048)))

const LATIN = new TextDecoder('latin1')

interface Line {
  name: string
  value: string
  at: number
  length: number
}
interface Head {
  first: string
  lines: Line[]
  /** Where the body starts. */
  end: number
}
/** Null when the empty line at the end isn't there yet. */
export function readHead(b: Bytes, at: number, end: number): Head | null {
  const text = b.ascii(at, end)
  const mark = /\r?\n\r?\n/.exec(text)
  if (mark == null) return null
  const lines: Line[] = []
  let first = ''
  let from = 0
  for (const line of text.slice(0, mark.index).split('\n')) {
    const own = line.replace(/\r$/, '')
    const colon = own.indexOf(':')
    if (from === 0) first = own
    else if (colon > 0) lines.push({ name: own.slice(0, colon).trim(), value: own.slice(colon + 1).trim(), at: at + from, length: own.length })
    from += line.length + 1
  }
  return { first, lines, end: at + mark.index + mark[0].length }
}
const headerOf = (head: Head, name: string): string | undefined => head.lines.find((l) => l.name.toLowerCase() === name)?.value

const LONGEST_HEAD = 256 * 1024

/** Finds the end of a message. A body without a length goes on until the connection ends. */
export const httpFramer = (state: TalkState): Framer => {
  let head = new Uint8Array(0)
  let body: ((piece: Uint8Array) => number | null) | null = null
  return {
    feed: (piece) => {
      if (body != null) return body(piece)
      const all = new Uint8Array(head.length + piece.length)
      all.set(head)
      all.set(piece, head.length)
      if (all.length >= 16 && !FIRST_LINE.test(LATIN.decode(all.subarray(0, 2048))) && LATIN.decode(all.subarray(0, 2048)).includes('\n')) throw new NotAMessage()
      const read = readHead(new Bytes(all), 0, all.length)
      if (read == null) {
        if (all.length > LONGEST_HEAD) throw new NotAMessage()
        head = all
        return null
      }
      const inHead = read.end - head.length
      body = bodyOf(read, state)
      const rest = body(piece.subarray(Math.max(0, inHead)))
      return rest == null ? null : Math.max(0, inHead) + rest
    }
  }
}

function bodyOf(head: Head, state: TalkState): (piece: Uint8Array) => number | null {
  const answer = /^HTTP\/\S+ (\d+)/.exec(head.first)
  const code = Number(answer?.[1] ?? 0)
  if (answer == null) state.asked.push(head.first.split(' ')[0])
  const asked = answer != null && code >= 200 ? state.asked.shift() : undefined
  if (asked === 'CONNECT' && code >= 200 && code < 300) {
    // From here on it only passes on what two others say
    state.changedTo = 'anything'
    return () => 0
  }
  if (code === 101) state.changedTo = headerOf(head, 'upgrade')?.toLowerCase()
  if (asked === 'HEAD' || code === 204 || code === 304 || (code >= 100 && code < 200)) return () => 0
  if (/chunked/i.test(headerOf(head, 'transfer-encoding') ?? '')) return chunks()
  const length = headerOf(head, 'content-length')
  if (length != null && /^\d+$/.test(length)) return counted(Number(length))
  return answer != null ? () => null : () => 0
}
function counted(total: number): (piece: Uint8Array) => number | null {
  let left = total
  return (piece) => {
    if (piece.length >= left) return left
    left -= piece.length
    return null
  }
}
/** Each piece of the body has its length in front, and one of length 0 is the last. */
function chunks(): (piece: Uint8Array) => number | null {
  let line = ''
  let left = 0
  let isLast = false
  return (piece) => {
    for (let i = 0; i < piece.length; ) {
      if (left > 0) {
        const step = Math.min(left, piece.length - i)
        left -= step
        i += step
        continue
      }
      const char = piece[i++]
      if (char !== 10) {
        if (char !== 13) line += String.fromCharCode(char)
        if (line.length > 4096) throw new NotAMessage()
        continue
      }
      if (isLast) {
        if (line === '') return i
      } else if (line !== '') {
        const size = /^[0-9a-f]+/i.exec(line)?.[0]
        if (size == null) throw new NotAMessage()
        left = parseInt(size, 16)
        isLast = left === 0
      }
      line = ''
    }
    return null
  }
}

const HEADER_IDS: Readonly<Record<string, string>> = {
  host: 'http.host', 'user-agent': 'http.user_agent', 'content-type': 'http.content_type', 'content-length': 'http.content_length_header', location: 'http.location', server: 'http.server', connection: 'http.connection', accept: 'http.accept', 'accept-encoding': 'http.accept_encoding', referer: 'http.referer',
  cookie: 'http.cookie', 'set-cookie': 'http.set_cookie', authorization: 'http.authorization', 'transfer-encoding': 'http.transfer_encoding', 'content-encoding': 'http.content_encoding', upgrade: 'http.upgrade', date: 'http.date', 'cache-control': 'http.cache_control'
}

const http =
  (protocol: 'http' | 'ssdp'): Decoder =>
  (b, at, end) => {
    const head = readHead(b, at, end)
    const line = head?.first ?? b.ascii(at, end).split(/\r?\n/, 1)[0]
    const isAnswer = line.startsWith('HTTP/')
    // An address can have spaces in it, though it shouldn't
    const parts = isAnswer ? line.split(' ') : (/^(\S+) (.*) (\S+)$/.exec(line)?.slice(1) ?? [line])
    const body = head?.end ?? end
    return {
      layer: {
        protocol,
        at,
        end,
        ...(head == null ? { problem: 'The end of it is missing.' } : {}),
        fields: () =>
          fieldsOf(b, (f) => {
            const [one, two] = [at + parts[0].length + 1, at + parts[0].length + parts[1]?.length + 2]
            if (isAnswer) {
              f.add('http.response.version', 'Version', at, parts[0].length, parts[0])
              f.add('http.response.code', 'Result', one, 3, Number(parts[1]))
              f.add('http.response.phrase', 'In words', two, parts.slice(2).join(' ').length, parts.slice(2).join(' '))
            } else {
              f.add('http.request.method', 'Asks to', at, parts[0].length, parts[0])
              f.add('http.request.uri', 'What', one, parts[1]?.length ?? 0, parts[1] ?? '')
              f.add('http.request.version', 'Version', two, parts[2]?.length ?? 0, parts[2] ?? '')
            }
            for (const l of head?.lines ?? []) {
              const id = HEADER_IDS[l.name.toLowerCase()]
              f.add(id, l.name, l.at, l.length, id === 'http.content_length_header' ? Number(l.value) : l.value)
            }
            if (end > body) f.add('http.file_data', 'Body', body, end - body, bytesText(end - body))
          }),
        info: () => {
          const type = head != null ? headerOf(head, 'content-type')?.split(';')[0] : undefined
          if (isAnswer) return `Answers ${parts.slice(1).join(' ')}${type != null ? `, ${type}` : ''}`
          return protocol === 'ssdp' ? ({ 'M-SEARCH': 'Looks for devices', NOTIFY: 'A device says it is here' }[parts[0]] ?? parts[0]) : `${parts[0]} ${parts[1] ?? ''}`
        }
      }
    }
  }
export const web = http('http')
export const ssdp = http('ssdp')

const KINDS: Readonly<Record<number, string>> = { 0: 'Goes on', 1: 'Text', 2: 'Bytes', 8: 'Close', 9: 'Ping', 10: 'Answer to a ping' }
/** Where the payload is. */
function socketHead(b: Bytes, at: number): { size: number; length: number } {
  const [second, short] = [b.u8(at + 1), b.u8(at + 1) & 0x7f]
  const size = 2 + (short === 126 ? 2 : short === 127 ? 8 : 0) + (second & 0x80 ? 4 : 0)
  return { size, length: short === 126 ? b.u16(at + 2) : short === 127 ? Number(b.u64(at + 2)) : short }
}
export const websocketFramer = byLength((b) => {
  const { size, length } = socketHead(b, 0)
  return size + length
})
export const websocket: Decoder = (b, at, end) => {
  const kind = b.u8(at) & 15
  const { size, length } = socketHead(b, at)
  const isMasked = (b.u8(at + 1) & 0x80) !== 0
  const isPacked = (b.u8(at) & 0x40) !== 0
  const text = (): string => {
    const bytes = b.part(at + size, Math.min(end, at + size + length)).slice()
    if (isMasked) for (let i = 0; i < bytes.length; i++) bytes[i] ^= b.u8(at + size - 4 + (i & 3))
    return new TextDecoder().decode(bytes)
  }
  return {
    layer: {
      protocol: 'websocket',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.add('websocket.fin', 'Last piece', at, 1, (b.u8(at) & 0x80) !== 0, b.u8(at) & 0x80 ? 'Yes' : 'No')
          f.add('websocket.opcode', 'Kind', at, 1, kind, KINDS[kind])
          f.add('websocket.mask', 'Mixed with a number', at + 1, 1, isMasked, isMasked ? 'Yes' : 'No')
          f.add('websocket.payload_length', 'Length', at + 1, 1, length, bytesText(length))
          if (length > 0 && kind === 1 && !isPacked) f.add('websocket.payload.text', 'Text', at + size, length, text())
          else if (length > 0) f.bytes(undefined, isPacked ? 'Compressed content' : 'Content', at + size, Math.min(length, end - at - size))
        }),
      info: () => (kind === 1 && !isPacked ? `Text: ${text().slice(0, 80)}` : kind < 8 ? `Sends ${bytesText(length)}` : (KINDS[kind] ?? `Message ${kind}`))
    }
  }
}
