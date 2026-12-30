import type { Bytes } from '../bytes'
import { bytesText, fieldsOf, type Decoder } from '../decode'
import { NotAMessage, byLength, type Framer } from './frame'

// Protocols that are lines of text: mail, files, remote terminals and logs.

const lines = (b: Bytes, at: number, end: number): Array<{ text: string; at: number; length: number }> => {
  const all: Array<{ text: string; at: number; length: number }> = []
  let from = at
  for (const text of b.ascii(at, end).split('\n')) {
    if (text !== '' || from < end) all.push({ text: text.replace(/\r$/, ''), at: from, length: text.length })
    from += text.length + 1
  }
  return all.filter((l) => l.at < end)
}
const printable = (text: string): string => text.replace(/[^\x20-\x7e\xa0-\xff]/g, '·')

/** Passwords are in the clear in these. They stay readable in the bytes, but not in a list that people share. */
const SECRET = /^(\S+ )?(PASS|LOGIN|AUTH(?:ENTICATE)?)\b/i
const hideSecret = (text: string): string => {
  const found = SECRET.exec(text)
  return found == null ? text : `${text.slice(0, found[0].length)}${text.length > found[0].length ? ' (hidden)' : ''}`
}

/** `own` is the port of the server, which answers with a number, or with OK in the case of POP. */
const commands =
  (protocol: 'ftp' | 'smtp' | 'pop' | 'imap', own: readonly number[]): Decoder =>
  (b, at, end, packet) => {
    const isAnswer = own.includes(packet.fromPort ?? 0) && !own.includes(packet.toPort ?? 0)
    b.u8(at)
    return {
      layer: {
        protocol,
        at,
        end,
        fields: () =>
          fieldsOf(b, (f) => {
            for (const l of lines(b, at, end)) {
              const code = /^(\d{3})[ -]?/.exec(l.text)
              const command = /^\S+/.exec(l.text)?.[0] ?? ''
              // The mail itself goes the same way as the commands
              const isMail = protocol === 'smtp' && !/^(HELO|EHLO|MAIL|RCPT|DATA|RSET|VRFY|EXPN|HELP|NOOP|QUIT|AUTH|STARTTLS|BDAT)\b/i.test(command)
              if (isAnswer) f.add(code != null ? { ftp: 'ftp.response.code', smtp: 'smtp.response.code' }[protocol as string] : undefined, 'Answer', l.at, l.length, code != null ? Number(code[1]) : printable(l.text), printable(l.text))
              else if (isMail) f.add(undefined, 'Text', l.at, l.length, printable(l.text))
              else f.add({ ftp: 'ftp.request.command', smtp: 'smtp.req.command', pop: 'pop.request.command' }[protocol as string], 'Command', l.at, l.length, command, printable(hideSecret(l.text)))
            }
          }),
        info: () => {
          const first = printable(hideSecret(lines(b, at, end)[0]?.text ?? ''))
          return `${isAnswer ? 'Answers' : 'Says'} ${first.slice(0, 120)}`
        }
      }
    }
  }
export const ftp = commands('ftp', [21])
export const smtp = commands('smtp', [25, 587])
export const pop = commands('pop', [110])
export const imap = commands('imap', [143])

const TELNET = { 251: 'Will', 252: 'Won’t', 253: 'Do', 254: 'Don’t' } as Readonly<Record<number, string>>
export const telnet: Decoder = (b, at, end) => ({
  layer: {
    protocol: 'telnet',
    at,
    end,
    fields: () =>
      fieldsOf(b, (f) => {
        for (let i = at; i < end; ) {
          if (b.u8(i) === 255 && i + 1 < end) {
            const command = b.u8(i + 1)
            const size = TELNET[command] != null ? 3 : command === 250 ? skipSettings(b, i, end) : 2
            f.add('telnet.cmd', 'Setting', i, Math.min(size, end - i), command, TELNET[command] != null ? `${TELNET[command]} ${b.u8(i + 2)}` : String(command))
            i += size
            continue
          }
          let stop = i
          while (stop < end && b.u8(stop) !== 255) stop++
          if (stop === i) return
          f.add('telnet.data', 'Text', i, stop - i, printable(b.ascii(i, stop)))
          i = stop
        }
      }),
    info: () => (b.u8(at) === 255 ? 'Agrees on settings' : `Sends “${printable(b.ascii(at, Math.min(end, at + 80)))}”`)
  }
})
function skipSettings(b: Bytes, at: number, end: number): number {
  for (let i = at + 2; i + 1 < end; i++) if (b.u8(i) === 255 && b.u8(i + 1) === 240) return i + 2 - at
  return end - at
}

const SSH: Readonly<Record<number, string>> = { 1: 'Ends the connection', 20: 'Tells which ways to encrypt it knows', 21: 'Encrypts from here on', 30: 'Sends its part of the key', 31: 'Sends its part of the key' }
export const looksLikeSsh = (b: Bytes, at: number, end: number): boolean => end - at >= 4 && b.ascii(at, at + 4) === 'SSH-'
/** A line with the version, then packets with their length, and then only noise. */
export const sshFramer = (): Framer => {
  let isLine = false
  let packet: Framer | null = null
  return {
    feed: (piece) => {
      if (packet == null && !isLine) {
        if (piece[0] === 0x53) isLine = true
        else packet = sshPacket()
      }
      if (packet != null) {
        try {
          return packet.feed(piece)
        } catch (err) {
          // From here on everything is encrypted, also the lengths
          if (err instanceof NotAMessage) return piece.length
          throw err
        }
      }
      const at = piece.indexOf(10)
      return at < 0 ? null : at + 1
    }
  }
}
const sshPacket = byLength((b) => {
  const length = b.u32(0)
  const known = b.size < 6 ? null : SSH[b.u8(5)]
  if (length > 35000 || length < 2) throw new NotAMessage()
  if (known === null) return null
  if (known === undefined || b.u8(4) >= length) throw new NotAMessage()
  return length + 4
})
export const ssh: Decoder = (b, at, end) => {
  const isLine = looksLikeSsh(b, at, end)
  const kind = !isLine && end - at >= 6 && b.u32(at) + 4 === end - at ? SSH[b.u8(at + 5)] : undefined
  b.u8(at)
  return {
    layer: {
      protocol: 'ssh',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          if (isLine) return void f.add('ssh.protocol', 'Program', at, end - at, b.ascii(at, end).trim())
          if (kind == null) return void f.add(undefined, 'Encrypted', at, end - at, bytesText(end - at))
          f.num('ssh.packet_length', 'Length', at, 4, bytesText)
          f.num('ssh.message_code', 'Message', at + 5, 1, (n) => SSH[n])
          if (b.u8(at + 5) !== 20) return
          let i = at + 22
          for (const [id, label] of [['ssh.kex_algorithms', 'Ways to agree on a key'], ['ssh.server_host_key_algorithms', 'Ways to prove who it is'], ['ssh.encryption_algorithms_client_to_server', 'Ways to encrypt'], ['ssh.encryption_algorithms_server_to_client', 'Ways to encrypt, back']] as const) {
            f.text(id, label, i + 4, b.u32(i))
            i += 4 + b.u32(i)
          }
        }),
      info: () => (isLine ? `Says that it is ${b.ascii(at, end).trim()}` : (kind ?? `Sends ${bytesText(end - at)}, encrypted`))
    }
  }
}

const TFTP = ['', 'Asks to read', 'Asks to write', 'Sends part', 'Got part', 'Error', 'Agrees on settings']
export const tftp: Decoder = (b, at, end) => {
  const kind = b.u16(at)
  const name = kind === 1 || kind === 2 ? b.ascii(at + 2, end).split('\0', 1)[0] : ''
  return {
    layer: {
      protocol: 'tftp',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.num('tftp.opcode', 'Message', at, 2, (n) => TFTP[n] ?? String(n))
          if (name !== '') f.add(kind === 1 ? 'tftp.source_file' : 'tftp.destination_file', 'File', at + 2, name.length, name)
          if (kind === 3 || kind === 4) f.num('tftp.block', 'Part', at + 2, 2)
          if (kind === 5) {
            f.num('tftp.error.code', 'Error', at + 2, 2)
            f.text('tftp.error.message', 'Reason', at + 4, Math.max(0, end - at - 5))
          }
        }),
      info: () => (name !== '' ? `${TFTP[kind]} ${name}` : kind === 3 || kind === 4 ? `${TFTP[kind]} ${b.u16(at + 2)}` : kind === 5 ? `Error: ${b.ascii(at + 4, Math.max(at + 4, end - 1))}` : (TFTP[kind] ?? `Message ${kind}`))
    }
  }
}

const LEVELS = ['Emergency', 'Alarm', 'Critical', 'Error', 'Warning', 'Notice', 'Information', 'Detail']
export const syslog: Decoder = (b, at, end) => {
  const mark = /^<(\d{1,3})>/.exec(b.ascii(at, Math.min(end, at + 5)))
  const level = Number(mark?.[1] ?? 0)
  const from = at + (mark?.[0].length ?? 0)
  return {
    layer: {
      protocol: 'syslog',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          if (mark != null) {
            f.add('syslog.facility', 'Part of the system', at + 1, mark[1].length, level >> 3)
            f.add('syslog.level', 'Weight', at + 1, mark[1].length, level & 7, LEVELS[level & 7])
          }
          f.text('syslog.msg', 'Line', from, end - from)
        }),
      info: () => `${mark != null ? `${LEVELS[level & 7]}: ` : ''}${printable(b.ascii(from, Math.min(end, from + 160)))}`
    }
  }
}
