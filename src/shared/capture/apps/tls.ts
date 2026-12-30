import { Bytes } from '../bytes'
import { bytesText, fieldsOf, hexText, type Decoder, type FieldList } from '../decode'
import { byLength } from './frame'

// TLS (RFC 5246 and 8446), which encrypts most connections, and the open part of QUIC (RFC 9000).
// What is encrypted stays that way: Shopfloor shows how two sides agree on it.

const RECORDS: Readonly<Record<number, string>> = { 20: 'Change to encryption', 21: 'Alert', 22: 'Handshake', 23: 'Encrypted data', 24: 'Heartbeat' }
const HANDSHAKES: Readonly<Record<number, readonly [name: string, info: string]>> = {
  0: ['Hello request', 'Asks to agree again'], 1: ['Client hello', 'Asks for an encrypted connection'], 2: ['Server hello', 'Agrees on how to encrypt'], 4: ['New ticket', 'Gives a ticket for next time'], 8: ['Encrypted extensions', 'More about the connection'], 11: ['Certificate', 'Shows who it is'], 12: ['Server key', 'Sends its part of the key'],
  13: ['Certificate request', 'Asks who the client is'], 14: ['Server hello done', 'Has said everything'], 15: ['Certificate check', 'Proves that the certificate is its own'], 16: ['Client key', 'Sends its part of the key'], 20: ['Finished', 'Is ready'], 22: ['Certificate status', 'Shows that the certificate still counts']
}
export const ALERTS: Readonly<Record<number, string>> = {
  0: 'Closes the connection', 10: 'Got a message it didn’t expect', 20: 'A message was changed on its way', 22: 'A message is too long', 40: 'Can’t agree on how to encrypt', 42: 'The certificate is damaged', 43: 'The certificate can’t be used for this', 44: 'The certificate was taken back', 45: 'The certificate has expired', 46: 'The certificate isn’t accepted', 47: 'A value is wrong',
  48: 'The certificate’s issuer isn’t known', 49: 'Access is refused', 50: 'A message can’t be read', 51: 'A check of the encryption failed', 70: 'The version is too old', 71: 'The encryption is too weak', 80: 'Something went wrong inside', 86: 'Falls back to an old version', 90: 'The user stopped it', 109: 'Something is missing', 112: 'Doesn’t know that name', 116: 'Needs a certificate from the client', 120: 'No common protocol'
}
const VERSIONS: Readonly<Record<number, string>> = { 0x0300: 'SSL 3', 0x0301: 'TLS 1.0', 0x0302: 'TLS 1.1', 0x0303: 'TLS 1.2', 0x0304: 'TLS 1.3' }
const versionName = (n: number): string => VERSIONS[n] ?? hexText(n, 4)
const SUITES: Readonly<Record<number, string>> = {
  0x1301: 'TLS_AES_128_GCM_SHA256', 0x1302: 'TLS_AES_256_GCM_SHA384', 0x1303: 'TLS_CHACHA20_POLY1305_SHA256', 0xc02b: 'TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256', 0xc02c: 'TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384', 0xc02f: 'TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256', 0xc030: 'TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384', 0xcca8: 'TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256', 0xcca9: 'TLS_ECDHE_ECDSA_WITH_CHACHA20_POLY1305_SHA256',
  0xc009: 'TLS_ECDHE_ECDSA_WITH_AES_128_CBC_SHA', 0xc00a: 'TLS_ECDHE_ECDSA_WITH_AES_256_CBC_SHA', 0xc013: 'TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA', 0xc014: 'TLS_ECDHE_RSA_WITH_AES_256_CBC_SHA', 0x009c: 'TLS_RSA_WITH_AES_128_GCM_SHA256', 0x009d: 'TLS_RSA_WITH_AES_256_GCM_SHA384', 0x002f: 'TLS_RSA_WITH_AES_128_CBC_SHA', 0x0035: 'TLS_RSA_WITH_AES_256_CBC_SHA', 0x000a: 'TLS_RSA_WITH_3DES_EDE_CBC_SHA', 0x0005: 'TLS_RSA_WITH_RC4_128_SHA', 0x00ff: 'Safe way to agree again', 0x5600: 'Falls back to an old version'
}
const suiteName = (n: number): string => SUITES[n] ?? hexText(n, 4)

export const looksLikeTls = (b: Bytes, at: number, end: number): boolean => end - at >= 5 && b.u8(at) >= 20 && b.u8(at) <= 24 && b.u8(at + 1) === 3 && b.u8(at + 2) <= 4 && b.u16(at + 3) > 0 && b.u16(at + 3) <= 16384 + 2048
export const tlsFramer = byLength((b) => (looksLikeTls(b, 0, b.size) || b.size < 5 ? b.u16(3) + 5 : -1))

interface Hello {
  version: number
  suitesAt: number
  suites: number
  extensions: Array<{ kind: number; at: number; length: number }>
}
function readHello(b: Bytes, at: number, end: number, isClient: boolean): Hello {
  let i = at + 34
  i += 1 + b.u8(i)
  const [suitesAt, suites] = isClient ? [i + 2, b.u16(i)] : [i, 2]
  i = suitesAt + suites
  i += isClient ? 1 + b.u8(i) : 1
  const extensions: Hello['extensions'] = []
  if (i + 2 <= end) {
    const stop = Math.min(end, i + 2 + b.u16(i))
    for (i += 2; i + 4 <= stop; ) {
      extensions.push({ kind: b.u16(i), at: i + 4, length: b.u16(i + 2) })
      i += 4 + b.u16(i + 2)
    }
  }
  return { version: b.u16(at), suitesAt, suites, extensions }
}
const serverName = (b: Bytes, hello: Hello): { name: string; at: number } | null => {
  const e = hello.extensions.find((x) => x.kind === 0)
  return e == null || e.length < 5 ? null : { name: b.ascii(e.at + 5, e.at + 5 + b.u16(e.at + 3)), at: e.at + 5 }
}
/** TLS 1.3 calls itself 1.2, and tells its real version further on. */
const realVersion = (b: Bytes, hello: Hello, isClient: boolean): number => {
  const e = hello.extensions.find((x) => x.kind === 43)
  if (e == null || e.length < 2) return hello.version
  if (!isClient) return b.u16(e.at)
  let best = 0
  for (let i = e.at + 1; i + 2 <= e.at + e.length; i += 2) if (VERSIONS[b.u16(i)] != null) best = Math.max(best, b.u16(i))
  return best || hello.version
}

function helloFields(f: FieldList, at: number, end: number, isClient: boolean): void {
  const { b } = f
  const hello = readHello(b, at, end, isClient)
  f.num('tls.handshake.version', 'Version', at, 2, versionName)
  f.bytes('tls.handshake.random', 'Random number', at + 2, 32)
  if (isClient) {
    f.group('Ways to encrypt', hello.suitesAt, hello.suites, hello.suites / 2, (inner) => {
      for (let i = hello.suitesAt; i < hello.suitesAt + hello.suites; i += 2) inner.num('tls.handshake.ciphersuite', 'Offers', i, 2, suiteName)
    })
  } else f.num('tls.handshake.ciphersuite', 'Encrypts with', hello.suitesAt, 2, suiteName)
  for (const e of hello.extensions) {
    b.part(e.at, e.at + e.length)
    const name = e.kind === 0 ? serverName(b, hello) : null
    if (name != null) f.add('tls.handshake.extensions_server_name', 'Name of the server', name.at, name.name.length, name.name)
    else if (e.kind === 43) {
      if (isClient) for (let i = e.at + 1; i + 2 <= e.at + e.length; i += 2) f.num('tls.handshake.extensions.supported_version', 'Can use', i, 2, versionName)
      else f.num('tls.handshake.extensions.supported_version', 'Uses', e.at, 2, versionName)
    } else if (e.kind === 16) for (let i = e.at + 2; i < e.at + e.length; i += 1 + b.u8(i)) f.text('tls.handshake.extensions_alpn_str', 'Protocol inside', i + 1, b.u8(i))
  }
}

/** The handshake messages of a record. Encrypted ones look like noise, and then their length doesn't fit. */
function* handshakes(b: Bytes, at: number, end: number): Generator<{ kind: number; at: number; end: number }> {
  for (let i = at; i < end; ) {
    if (i + 4 > end) return
    const [kind, length] = [b.u8(i), b.u24(i + 1)]
    // Encrypted ones can start with zeros
    if (HANDSHAKES[kind] == null || (kind === 0 && end - at !== 4) || i + 4 + length > end) return
    yield { kind, at: i, end: i + 4 + length }
    i += 4 + length
  }
}

export const tls: Decoder = (b, at, end) => {
  const kind = b.u8(at)
  const body = at + 5
  const length = b.u16(at + 3)
  b.part(at, body)
  // An alert that is encrypted is longer than its two bytes
  const isOpenAlert = kind === 21 && length === 2
  return {
    layer: {
      protocol: 'tls',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.num('tls.record.content_type', 'Kind', at, 1, (n) => RECORDS[n] ?? String(n))
          f.num('tls.record.version', 'Version', at + 1, 2, versionName)
          f.num('tls.record.length', 'Length', at + 3, 2, bytesText)
          if (isOpenAlert) {
            f.num('tls.alert_message.level', 'Weight', body, 1, (n) => (n === 2 ? 'Ends the connection' : 'Warning'))
            f.num('tls.alert_message.desc', 'Reason', body + 1, 1, (n) => ALERTS[n] ?? String(n))
          }
          if (kind !== 22) return
          for (const m of handshakes(b, body, end)) {
            f.group(HANDSHAKES[m.kind][0], m.at, m.end - m.at, bytesText(m.end - m.at), (inner) => {
              inner.num('tls.handshake.type', 'Message', m.at, 1, (n) => HANDSHAKES[n][0])
              if (m.kind === 1 || m.kind === 2) helloFields(inner, m.at + 4, m.end, m.kind === 1)
              if (m.kind === 11) certificates(inner, m.at + 4, m.end)
            })
          }
        }),
      info: () => {
        if (kind === 21) return isOpenAlert ? `Alert: ${ALERTS[b.u8(body + 1)] ?? b.u8(body + 1)}` : 'Encrypted alert'
        if (kind === 23) return `Sends ${bytesText(length)}, encrypted`
        if (kind === 20) return 'Encrypts from here on'
        if (kind !== 22) return RECORDS[kind] ?? `Record ${kind}`
        const texts: string[] = []
        for (const m of handshakes(b, body, end)) {
          if (m.kind !== 1 && m.kind !== 2) texts.push(HANDSHAKES[m.kind][1])
          else {
            const hello = readHello(b, m.at + 4, m.end, m.kind === 1)
            const [version, name] = [versionName(realVersion(b, hello, m.kind === 1)), serverName(b, hello)]
            texts.push(m.kind === 1 ? `Asks ${name?.name ?? 'the server'} for an encrypted connection (${version})` : `Agrees on ${version} with ${suiteName(b.u16(hello.suitesAt))}`)
          }
        }
        return texts.length === 0 ? 'Handshake, encrypted or in pieces' : texts.join('. ')
      }
    }
  }
}

/** An entry of a certificate: its kind, and where its content is. */
function der(b: Bytes, at: number): { tag: number; from: number; to: number } {
  const first = b.u8(at + 1)
  if (first < 0x80) return { tag: b.u8(at), from: at + 2, to: at + 2 + first }
  let length = 0
  const count = first & 0x7f
  if (count === 0 || count > 3) return { tag: b.u8(at), from: at + 2, to: b.size }
  for (let i = 0; i < count; i++) length = length * 256 + b.u8(at + 2 + i)
  return { tag: b.u8(at), from: at + 2 + count, to: at + 2 + count + length }
}
const NAME_PARTS: Readonly<Record<string, string>> = { '550403': 'CN', '55040a': 'O', '55040b': 'OU', '550406': 'C' }
function derName(b: Bytes, from: number, to: number): string {
  const parts: string[] = []
  for (let i = from; i < to; ) {
    const set = der(b, i)
    const pair = der(b, set.from)
    const [oid, value] = [der(b, pair.from), der(b, der(b, pair.from).to)]
    const short = NAME_PARTS[b.hex(oid.from, oid.to)]
    if (short != null) parts.push(`${short}=${b.text(value.from, value.to)}`)
    i = set.to
  }
  return parts.join(', ')
}
function derTime(b: Bytes, at: number): string {
  const { tag, from, to } = der(b, at)
  const text = b.ascii(from, to)
  const [year, rest] = tag === 0x17 ? [Number(text.slice(0, 2)) + (Number(text.slice(0, 2)) < 50 ? 2000 : 1900), text.slice(2)] : [Number(text.slice(0, 4)), text.slice(4)]
  return `${year}-${rest.slice(0, 2)}-${rest.slice(2, 4)} ${rest.slice(4, 6)}:${rest.slice(6, 8)}`
}
/** Who it is for, who says so, and until when (RFC 5280). */
function certificates(f: FieldList, from: number, end: number): void {
  const { b } = f
  // TLS 1.3 has one more length in front, but it encrypts its certificates
  for (let i = from + 3; i + 3 < end; ) {
    const length = b.u24(i)
    const at = i + 3
    f.group('Certificate', at, length, bytesText(length), (inner) => {
      let k = der(b, der(b, at).from).from
      // The version can be left out. After it come a number and how it is signed
      if (b.u8(k) === 0xa0) k = der(b, k).to
      k = der(b, der(b, k).to).to
      const issuer = der(b, k)
      const dates = der(b, issuer.to)
      const owner = der(b, dates.to)
      inner.add('x509sat.subject', 'For', owner.from, owner.to - owner.from, derName(b, owner.from, owner.to))
      inner.add('x509sat.issuer', 'Issued by', issuer.from, issuer.to - issuer.from, derName(b, issuer.from, issuer.to))
      inner.add('x509af.notBefore', 'Valid from', dates.from, der(b, dates.from).to - dates.from, derTime(b, dates.from))
      const until = der(b, dates.from).to
      inner.add('x509af.notAfter', 'Valid until', until, dates.to - until, derTime(b, until))
    })
    i = at + length
  }
}

const QUIC_VERSIONS: Readonly<Record<number, string>> = { 0: 'Which versions there are', 1: '1', 0x6b3343cf: '2' }
export const looksLikeQuic = (b: Bytes, at: number, end: number): boolean => end - at >= 7 && (b.u8(at) & 0xc0) === 0xc0 && (QUIC_VERSIONS[b.u32(at + 1)] != null || b.u32(at + 1) >>> 8 === 0xff0000) && b.u8(at + 5) <= 20
export const quic: Decoder = (b, at, end) => {
  const first = b.u8(at)
  const isLong = (first & 0x80) !== 0
  const version = isLong ? b.u32(at + 1) : 0
  const kinds = version === 0x6b3343cf ? ['Repeat with a token', 'Start', 'Early data', 'Handshake'] : ['Start', 'Early data', 'Handshake', 'Repeat with a token']
  const kind = version === 0 ? 'Versions' : kinds[(first >> 4) & 3]
  return {
    layer: {
      protocol: 'quic',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.add('quic.header_form', 'Header', at, 1, isLong, isLong ? 'Long' : 'Short')
          if (!isLong) return void f.add(undefined, 'Encrypted', at, end - at, bytesText(end - at))
          f.num('quic.version', 'Version', at + 1, 4, (n) => QUIC_VERSIONS[n] ?? hexText(n, 8))
          if (version !== 0) f.add('quic.long.packet_type', 'Kind', at, 1, (first >> 4) & 3, kind)
          const to = b.u8(at + 5)
          f.bytes('quic.dcid', 'To connection', at + 6, to)
          f.bytes('quic.scid', 'From connection', at + 7 + to, b.u8(at + 6 + to))
        }),
      info: () => (isLong ? (kind === 'Start' ? 'Starts an encrypted connection' : `Sets up an encrypted connection: ${kind.toLowerCase()}`) : `Sends ${bytesText(end - at)}, encrypted`)
    }
  }
}
