import type { Bytes } from '../bytes'
import { bytesText, fieldsOf, hexText, type Decoder, type FieldList } from '../decode'
import { byLength } from './frame'

// What sensors, machines and network devices talk: MQTT, CoAP (RFC 7252), Modbus and SNMP (RFC 3416).

const MQTT = ['', 'Connect', 'Connect answer', 'Publish', 'Publish received', 'Publish answer 1', 'Publish answer 2', 'Publish answer 3', 'Subscribe', 'Subscribe answer', 'Unsubscribe', 'Unsubscribe answer', 'Ping', 'Ping answer', 'Disconnect', 'Sign in further']
/** A length of one to four bytes, with seven bits in each. */
function mqttLength(b: Bytes, at: number): { value: number; next: number } {
  let value = 0
  for (let i = 0; i < 4; i++) {
    const byte = b.u8(at + i)
    value += (byte & 0x7f) * 128 ** i
    if (byte < 0x80) return { value, next: at + i + 1 }
  }
  return { value: -1, next: at + 4 }
}
export const mqttFramer = byLength((b) => {
  if (b.u8(0) >> 4 === 0) return -1
  const { value, next } = mqttLength(b, 1)
  return value < 0 ? -1 : value + next
})
export const looksLikeMqtt = (b: Bytes, at: number, end: number): boolean => {
  if (end - at < 10 || b.u8(at) !== 0x10) return false
  const { next } = mqttLength(b, at + 1)
  return b.has(next, 8) && ['MQTT', 'MQIs'].includes(b.ascii(next + 2, next + 6))
}
const REFUSED = ['Accepted', 'The version isn’t supported', 'The client’s name isn’t accepted', 'The server isn’t available', 'Wrong name or password', 'Not allowed']
export const mqtt: Decoder = (b, at, end) => {
  const kind = b.u8(at) >> 4
  const { value: length, next: body } = mqttLength(b, at + 1)
  const short = (i: number): string => b.text(i + 2, i + 2 + b.u16(i))
  const connect = (): { client: number; level: number; flags: number; keep: number } => {
    const i = body + 2 + b.u16(body)
    // Version 5 has properties before the client's name
    const properties = b.u8(i) === 5 ? mqttLength(b, i + 4) : null
    return { level: i, flags: b.u8(i + 1), keep: i + 2, client: properties != null ? properties.next + properties.value : i + 4 }
  }
  const quality = (b.u8(at) >> 1) & 3
  return {
    layer: {
      protocol: 'mqtt',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.add('mqtt.msgtype', 'Message', at, 1, kind, MQTT[kind])
          f.add('mqtt.len', 'Length', at + 1, body - at - 1, length, bytesText(length))
          if (kind === 1) {
            const c = connect()
            f.num('mqtt.ver', 'Version', c.level, 1, (n) => ({ 3: '3.1', 4: '3.1.1', 5: '5' })[n] ?? String(n))
            f.add('mqtt.conflag.cleansess', 'Forget earlier messages', c.level + 1, 1, (c.flags & 2) !== 0, c.flags & 2 ? 'Yes' : 'No')
            f.add('mqtt.conflag.uname', 'Has a name', c.level + 1, 1, (c.flags & 0x80) !== 0, c.flags & 0x80 ? 'Yes' : 'No')
            f.add('mqtt.conflag.passwd', 'Has a password', c.level + 1, 1, (c.flags & 0x40) !== 0, c.flags & 0x40 ? 'Yes' : 'No')
            f.num('mqtt.kalive', 'Says something every', c.keep, 2, (s) => `${s} s`)
            f.text('mqtt.clientid', 'Client', c.client + 2, b.u16(c.client))
          } else if (kind === 2) f.num('mqtt.conack.val', 'Result', body + 1, 1, (n) => REFUSED[n] ?? hexText(n))
          else if (kind === 3) {
            f.add('mqtt.qos', 'Delivered', at, 1, quality, ['At most once', 'At least once', 'Exactly once', 'Unknown'][quality])
            f.add('mqtt.retain', 'Kept for later', at, 1, (b.u8(at) & 1) !== 0, b.u8(at) & 1 ? 'Yes' : 'No')
            f.text('mqtt.topic', 'Topic', body + 2, b.u16(body))
            const from = body + 2 + b.u16(body) + (quality > 0 ? 2 : 0)
            if (quality > 0) f.num('mqtt.msgid', 'Number', from - 2, 2)
            if (end > from) f.add(undefined, 'Content', from, end - from, b.text(from, Math.min(end, from + 500)))
          } else if ((kind >= 4 && kind <= 11) && length >= 2) {
            f.num('mqtt.msgid', 'Number', body, 2)
            if (kind === 8 || kind === 10) for (let i = body + 2; i + 2 < end; i += 2 + b.u16(i) + (kind === 8 ? 1 : 0)) f.text('mqtt.topic', 'Topic', i + 2, b.u16(i))
          }
        }),
      info: () => {
        if (kind === 1) return `Signs in as ${short(connect().client) || 'nobody'}`
        if (kind === 2) return b.u8(body + 1) === 0 ? 'Lets it in' : `Refuses: ${REFUSED[b.u8(body + 1)] ?? hexText(b.u8(body + 1))}`
        if (kind === 3) return `Publishes ${short(body)}`
        if (kind === 8) return `Subscribes to ${short(body + 2)}`
        return MQTT[kind] || `Message ${kind}`
      }
    }
  }
}

const COAP_METHODS = ['Empty', 'GET', 'POST', 'PUT', 'DELETE', 'FETCH', 'PATCH', 'iPATCH']
/** The numbers of the options build on each other, and long ones take more bytes. */
function* coapOptions(b: Bytes, from: number, end: number): Generator<{ kind: number; at: number; length: number }> {
  let kind = 0
  for (let i = from; i < end; ) {
    const first = b.u8(i++)
    if (first === 0xff) return void (yield { kind: -1, at: i, length: end - i })
    const [delta, length] = [first >> 4, first & 15].map((n) => {
      if (n === 13) return b.u8(i++) + 13
      if (n === 14) return b.u16((i += 2) - 2) + 269
      return n
    })
    if (first >> 4 === 15 || (first & 15) === 15) return
    kind += delta
    b.part(i, i + length)
    yield { kind, at: i, length }
    i += length
  }
}
const COAP_OPTIONS: Readonly<Record<number, readonly [id: string, label: string]>> = { 3: ['coap.opt.uri_host', 'Computer'], 11: ['coap.opt.uri_path', 'What'], 15: ['coap.opt.uri_query', 'Question'], 8: ['coap.opt.location_path', 'New place'] }
export const coap: Decoder = (b, at, end) => {
  const [first, code] = [b.u8(at), b.u8(at + 1)]
  const options = at + 4 + (first & 15)
  const isAnswer = code >= 0x40
  const codeText = isAnswer ? `${code >> 5}.${String(code & 31).padStart(2, '0')}` : (COAP_METHODS[code] ?? String(code))
  b.u16(at + 2)
  return {
    layer: {
      protocol: 'coap',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.add('coap.version', 'Version', at, 1, first >> 6)
          f.add('coap.type', 'Kind', at, 1, (first >> 4) & 3, ['Has to be confirmed', 'Needs no answer', 'Confirms', 'Refuses'][(first >> 4) & 3])
          f.add('coap.code', isAnswer ? 'Result' : 'Asks to', at + 1, 1, code, codeText)
          f.num('coap.mid', 'Number', at + 2, 2)
          if ((first & 15) > 0) f.bytes('coap.token', 'Belongs to', at + 4, first & 15)
          for (const o of coapOptions(b, options, end)) {
            const known = COAP_OPTIONS[o.kind]
            if (o.kind < 0) f.add(undefined, 'Content', o.at, o.length, bytesText(o.length))
            else if (known != null) f.text(known[0], known[1], o.at, o.length)
            else f.bytes(undefined, `Option ${o.kind}`, o.at, o.length)
          }
        }),
      info: () => {
        const path = [...coapOptions(b, options, end)].filter((o) => o.kind === 11).map((o) => b.text(o.at, o.at + o.length))
        return code === 0 ? ['Ping', 'Empty', 'Confirms', 'Refuses'][(first >> 4) & 3] : isAnswer ? `Answers ${codeText}` : `${codeText} /${path.join('/')}`
      }
    }
  }
}

const MODBUS: Readonly<Record<number, string>> = { 1: 'Read switches', 2: 'Read inputs', 3: 'Read values', 4: 'Read measured values', 5: 'Set a switch', 6: 'Set a value', 15: 'Set switches', 16: 'Set values', 22: 'Change bits of a value', 23: 'Read and set values', 43: 'Tell what it is' }
const MODBUS_ERRORS: Readonly<Record<number, string>> = { 1: 'It can’t do that', 2: 'There is no such address', 3: 'The value is wrong', 4: 'The device failed', 5: 'It needs more time', 6: 'It is busy', 10: 'There is no way to it', 11: 'The device doesn’t answer' }
export const modbusFramer = byLength((b) => (b.u16(2) !== 0 || b.u16(4) < 2 || b.u16(4) > 260 ? -1 : b.u16(4) + 6))
export const modbus: Decoder = (b, at, end, packet) => {
  const code = b.u8(at + 7)
  const isError = code >= 0x80
  const does = MODBUS[code & 0x7f] ?? `Task ${code & 0x7f}`
  const isAnswer = packet.fromPort === 502
  return {
    layer: {
      protocol: 'mbtcp',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f) => {
          f.num('mbtcp.trans_id', 'Number of the question', at, 2)
          f.num('mbtcp.len', 'Length', at + 4, 2, bytesText)
          f.num('mbtcp.unit_id', 'Device', at + 6, 1)
          f.add('modbus.func_code', 'Task', at + 7, 1, code & 0x7f, does)
          if (isError) f.num('modbus.exception_code', 'Error', at + 8, 1, (n) => MODBUS_ERRORS[n] ?? String(n))
          else if (!isAnswer && end >= at + 12) {
            f.num('modbus.reference_num', 'From address', at + 8, 2)
            if (code === 5 || code === 6) f.num('modbus.data', 'Value', at + 10, 2)
            else f.num([1, 2, 15].includes(code) ? 'modbus.bit_cnt' : 'modbus.word_cnt', 'How many', at + 10, 2)
          } else if (isAnswer && code <= 4) {
            f.num('modbus.byte_cnt', 'Length of the values', at + 8, 1, bytesText)
            if (code >= 3) for (let i = at + 9, n = 0; i + 2 <= end; i += 2, n++) f.num('modbus.regval_uint16', `Value ${n + 1}`, i, 2)
            else f.bytes('modbus.data', 'Switches', at + 9, end - at - 9)
          } else if (end > at + 8) f.bytes('modbus.data', 'Content', at + 8, end - at - 8)
        }),
      info: () => (isError ? `Error: ${MODBUS_ERRORS[b.u8(at + 8)] ?? b.u8(at + 8)}` : `${isAnswer ? 'Answers: ' : ''}${does}${!isAnswer && end >= at + 12 ? `, from address ${b.u16(at + 8)}` : ''}`)
    }
  }
}

interface Ber {
  tag: number
  from: number
  to: number
}
function ber(b: Bytes, at: number): Ber {
  const first = b.u8(at + 1)
  const count = first < 0x80 ? 0 : first & 0x7f
  let length = count === 0 ? first : 0
  for (let i = 0; i < Math.min(count, 4); i++) length = length * 256 + b.u8(at + 2 + i)
  return { tag: b.u8(at), from: at + 2 + count, to: at + 2 + count + length }
}
const berNumber = (b: Bytes, { from, to }: Ber): number => {
  if (to <= from) return 0
  let n = b.u8(from) >= 0x80 ? -1 : 0
  for (let i = from; i < Math.min(to, from + 7); i++) n = n * 256 + b.u8(i)
  return n
}
function berObject(b: Bytes, { from, to }: Ber): string {
  const parts: number[] = []
  let n = 0
  for (let i = from; i < to; i++) {
    n = n * 128 + (b.u8(i) & 0x7f)
    if (b.u8(i) >= 0x80) continue
    if (parts.length === 0) parts.push(...(n < 40 ? [0, n] : n < 80 ? [1, n - 40] : [2, n - 80]))
    else parts.push(n)
    n = 0
  }
  return parts.join('.')
}
function berText(b: Bytes, v: Ber): string {
  if (v.tag === 5) return 'Nothing'
  if (v.tag === 6) return berObject(b, v)
  if (v.tag === 0x40 && v.to - v.from === 4) return b.ipv4(v.from)
  if (v.tag === 4) {
    const text = b.text(v.from, v.to)
    return /^[\p{L}\p{N}\p{P}\p{S}\s]*$/u.test(text) ? text : b.hex(v.from, v.to)
  }
  return { 0x80: 'There is no such object', 0x81: 'There is no such entry', 0x82: 'That was the last one' }[v.tag] ?? String(berNumber(b, v))
}
const SNMP: Readonly<Record<number, string>> = { 0xa0: 'Asks for', 0xa1: 'Asks for what follows', 0xa2: 'Answers', 0xa3: 'Sets', 0xa4: 'Reports, the old way', 0xa5: 'Asks for a lot after', 0xa6: 'Reports, wants an answer', 0xa7: 'Reports', 0xa8: 'Tells about an error' }
export const snmp: Decoder = (b, at, end) => {
  const all = ber(b, at)
  const version = ber(b, all.from)
  const number = berNumber(b, version)
  const community = ber(b, version.to)
  const request = number <= 1 ? ber(b, community.to) : null
  const values = function* (): Generator<{ name: string; value: Ber; at: number }> {
    if (request == null) return
    // The old way to report has five values in front, and others three
    let list = ber(b, request.from)
    for (let n = 0; n < (request.tag === 0xa4 ? 5 : 3); n++) list = ber(b, list.to)
    for (let i = list.from; i < Math.min(list.to, end); ) {
      const pair = ber(b, i)
      const name = ber(b, pair.from)
      yield { name: berObject(b, name), value: ber(b, name.to), at: i }
      i = pair.to
    }
  }
  return {
    layer: {
      protocol: 'snmp',
      at,
      end,
      fields: () =>
        fieldsOf(b, (f: FieldList) => {
          f.add('snmp.version', 'Version', version.from, version.to - version.from, number, { 0: '1', 1: '2c', 3: '3' }[number])
          if (request == null) return void f.add(undefined, 'Protected', version.to, end - version.to, bytesText(end - version.to))
          f.add('snmp.community', 'Shared password', community.from, community.to - community.from, b.text(community.from, community.to))
          f.add('snmp.data', 'Message', community.to, 1, request.tag - 0xa0, SNMP[request.tag])
          if (request.tag === 0xa4) {
            for (const v of values()) f.add('snmp.name', v.name, v.at, v.value.to - v.at, v.name, berText(b, v.value))
            return
          }
          const id = ber(b, request.from)
          const error = ber(b, id.to)
          f.add('snmp.request_id', 'Number of the question', id.from, id.to - id.from, berNumber(b, id))
          if (request.tag !== 0xa5) f.add('snmp.error_status', 'Error', error.from, error.to - error.from, berNumber(b, error), berNumber(b, error) === 0 ? 'None' : undefined)
          for (const v of values()) f.add('snmp.name', v.name, v.at, v.value.to - v.at, v.name, berText(b, v.value))
        }),
      info: () => {
        if (request == null) return 'A protected message'
        const names = [...values()].map((v) => v.name)
        return `${SNMP[request.tag] ?? 'Message'}${names.length > 0 ? ` ${names.slice(0, 2).join(', ')}${names.length > 2 ? ' and more' : ''}` : ''}`
      }
    }
  }
}
