import type { Field } from './decode'
import { FILTER_FIELDS, filterField, type FilterField } from './filter-fields'
import { TUNNELED, type CaptureIndex } from './index-file'
import { PROTOCOLS, numberOf } from './protocols'
import { infoOf, openPacket, type Opened } from './read-packet'
import { NOTES } from './tcp-notes'

// ---------------------------------------------------------------------------
// Finds packets. Simple words are what a beginner types: an address, a
// protocol, a port or some text. Expressions are those of Wireshark's display
// filters, as far as the fields that Shopfloor reads go.
//
// Most packets are decided by the few things that the index knows of each. Only
// the others are read from the file, because that takes about a hundred times
// longer.
// ---------------------------------------------------------------------------

/** What is wrong with a filter, and where. */
export class FilterError extends Error {
  constructor(message: string, readonly at: number, readonly length: number) {
    super(message)
  }
}

/** One packet, opened only when a test asks for what is in it. */
export class Subject {
  private opened: Opened | null = null
  private readonly lists = new Map<string, Field[]>()
  constructor(readonly index: CaptureIndex, readonly i: number, readonly streams: Streams) {}
  get open(): Opened {
    return (this.opened ??= openPacket(this.index, this.i))
  }
  has(protocols: readonly string[]): boolean {
    // An error of ICMP has the start of the packet that it is about
    const isQuoted = (all: readonly Field[]): boolean => all.some((f) => protocols.some((p) => f.id?.startsWith(`${p}.`)) || isQuoted(f.inside ?? []))
    return this.open.d.layers.some((l) => protocols.includes(l.protocol) || (l.protocol.startsWith('icmp') && isQuoted(l.fields())))
  }
  /** Every field with this name, also when it is there several times. */
  fields({ id, in: where }: FilterField): Field[] {
    let found = this.lists.get(id)
    if (found == null) {
      found = []
      const look = (all: readonly Field[]): void => {
        for (const f of all) {
          if (f.id === id) found?.push(f)
          if (f.inside != null) look(f.inside)
        }
      }
      for (const layer of this.open.d.layers) if (where.includes(layer.protocol) || layer.protocol.startsWith('icmp')) look(layer.fields())
      this.lists.set(id, found)
    }
    return found
  }
}

/** The numbers that Wireshark gives to conversations. */
export class Streams {
  private numbers: Uint32Array | null = null
  constructor(private readonly index: CaptureIndex) {}
  of(talk: number): number {
    if (this.numbers == null) {
      const next = { tcp: 0, udp: 0, other: 0 }
      this.numbers = Uint32Array.from(this.index.talks, ({ kind }) => next[kind]++)
    }
    return this.numbers[talk]
  }
}

export interface Test {
  /** From the index alone. Undefined when that isn't enough. */
  quick: (index: CaptureIndex, i: number, streams: Streams) => boolean | undefined
  full: (p: Subject) => boolean
}

const exact = (quick: (index: CaptureIndex, i: number, streams: Streams) => boolean): Test => ({ quick, full: (p) => quick(p.index, p.i, p.streams) })
const both = (tests: Test[]): Test => ({
  quick: (index, i, s) => {
    let all: boolean | undefined = true
    for (const t of tests) {
      const is = t.quick(index, i, s)
      if (is === false) return false
      if (is == null) all = undefined
    }
    return all
  },
  full: (p) => tests.every((t) => t.full(p))
})
const either = (tests: Test[]): Test => ({
  quick: (index, i, s) => {
    let any: boolean | undefined = false
    for (const t of tests) {
      const is = t.quick(index, i, s)
      if (is === true) return true
      if (is == null) any = undefined
    }
    return any
  },
  full: (p) => tests.some((t) => t.full(p))
})
const not = (test: Test): Test => ({
  quick: (index, i, s) => {
    const is = test.quick(index, i, s)
    return is == null ? undefined : !is
  },
  full: (p) => !test.full(p)
})

const ICMP = [numberOf('icmp'), numberOf('icmpv6')]
const APP_FROM = numberOf('udp') + 1
const kindOf = (index: CaptureIndex, i: number): string => index.talks[index.packets.talk[i]].kind
/** It has another packet in it, whose addresses and ports count too. */
const isTunneled = (index: CaptureIndex, i: number): boolean => (index.packets.notes[i] & TUNNELED) !== 0 || ICMP.includes(index.packets.protocol[i])

/** Whether a packet can have one of these protocols at all. */
function mayHave(protocols: readonly string[]): (index: CaptureIndex, i: number) => boolean {
  const numbers = new Set(protocols.map(numberOf))
  const areApps = protocols.every((p) => numberOf(p) >= APP_FROM)
  return (index, i) => {
    if (areApps) return numbers.has(index.packets.protocol[i])
    if (protocols.length === 1 && (protocols[0] === 'tcp' || protocols[0] === 'udp')) return kindOf(index, i) === protocols[0] || isTunneled(index, i)
    return true
  }
}

/** A protocol is anywhere in the packet. */
function hasProtocol(...protocols: string[]): Test {
  const may = mayHave(protocols)
  const numbers = new Set(protocols.map(numberOf))
  return {
    quick: (index, i) => {
      if (numbers.has(index.packets.protocol[i]) && !protocols.every((p) => numberOf(p) >= APP_FROM)) return true
      return may(index, i) ? undefined : false
    },
    full: (p) => p.has(protocols)
  }
}

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

/** The bits of an address, or null when it isn't one. */
export function addressBits(text: string): { bits: bigint; size: 32 | 128 } | null {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text)
  if (v4 != null) {
    const parts = v4.slice(1).map(Number)
    return parts.some((n) => n > 255) ? null : { bits: parts.reduce((all, n) => (all << 8n) | BigInt(n), 0n), size: 32 }
  }
  if (!/^[0-9a-f:.]*:[0-9a-f:.]*$/i.test(text) || /:::|::.*::/.test(text)) return null
  const last = /(?:^|:)(\d+\.\d+\.\d+\.\d+)$/.exec(text)?.[1]
  let whole = text
  if (last != null) {
    const inner = addressBits(last)
    if (inner == null) return null
    whole = text.slice(0, -last.length) + (inner.bits >> 16n).toString(16) + ':' + (inner.bits & 0xffffn).toString(16)
  }
  const [head, tail] = whole.split('::') as [string, string | undefined]
  const [front, back] = [head, tail ?? ''].map((t) => (t === '' ? [] : t.split(':')))
  const zeros = 8 - front.length - back.length
  if (tail == null ? zeros !== 0 : zeros < 1) return null
  const parts = [...front, ...Array.from({ length: zeros }, () => '0'), ...back]
  if (parts.some((p) => !/^[0-9a-f]{1,4}$/i.test(p))) return null
  return { bits: parts.reduce((all, p) => (all << 16n) | BigInt(`0x${p}`), 0n), size: 128 }
}

/** An address, or all addresses of a network such as 10.0.0.0/8. Null when it is neither. */
export function addressMatch(text: string): ((address: string) => boolean) | null {
  const [address, length, more] = text.split('/') as [string, string | undefined, string | undefined]
  const wanted = addressBits(address)
  if (wanted == null || more != null || (length != null && (!/^\d+$/.test(length) || Number(length) > wanted.size))) return null
  const shift = BigInt(wanted.size - Number(length ?? wanted.size))
  const known = new Map<string, boolean>()
  return (other) => {
    let is = known.get(other)
    if (is == null) {
      const bits = addressBits(other)
      is = bits?.size === wanted.size && bits.bits >> shift === wanted.bits >> shift
      known.set(other, is)
    }
    return is
  }
}
const MAC = /^[0-9a-f]{2}([:-])[0-9a-f]{2}(?:\1[0-9a-f]{2}){4}$/i
const macText = (text: string): string => text.toLowerCase().replaceAll('-', ':')

/** Either side of a packet has a name that fits. The check runs once for each name. */
function sides(fits: (name: string) => boolean): (index: CaptureIndex, i: number) => boolean {
  let known: { index: CaptureIndex; fit: Uint8Array } | null = null
  return (index, i) => {
    if (known?.index !== index || known.fit.length !== index.names.length) known = { index, fit: Uint8Array.from(index.names, (n) => (fits(n) ? 1 : 0)) }
    return known.fit[index.packets.from[i]] === 1 || known.fit[index.packets.to[i]] === 1
  }
}

// ---------------------------------------------------------------------------
// Simple words
// ---------------------------------------------------------------------------

/** Looks for small letters, and takes large ones for the same. Turning every packet into text takes ten times longer. */
export function hasLetters(data: Uint8Array, letters: Uint8Array): boolean {
  if (letters.length === 0) return true
  const small = (n: number): number => (n >= 65 && n <= 90 ? n + 32 : n)
  const [first] = letters
  const large = first >= 97 && first <= 122 ? first - 32 : first
  const last = data.length - letters.length
  for (let i = 0; i <= last; i++) {
    const n = data[i]
    if (n !== first && n !== large) continue
    let same = 1
    while (same < letters.length && small(data[i + same]) === letters[same]) same++
    if (same === letters.length) return true
  }
  return false
}

/** What a person sees of a packet, or what is in it. */
function hasText(text: string): Test {
  const wanted = text.toLowerCase()
  const letters = new TextEncoder().encode(wanted)
  return {
    quick: () => undefined,
    full: (p) => {
      if (p.open.sources.some((b) => hasLetters(b.data, letters))) return true
      return infoOf(p.index, p.i, p.open.d).toLowerCase().includes(wanted)
    }
  }
}

const portTest = (port: number): Test => exact(({ packets }, i) => packets.fromPort[i] === port || packets.toPort[i] === port)
const isPort = (n: number): boolean => n > 0 && n < 65536

function wordTest(word: string): Test {
  const port = /^:(\d+)$/.exec(word)?.[1]
  if (port != null && isPort(Number(port))) return portTest(Number(port))
  const own = PROTOCOLS.filter((p) => p.id !== 'data' && (p.id === word.toLowerCase() || p.name.toLowerCase() === word.toLowerCase())).map((p) => p.id)
  if (own.length > 0) return hasProtocol(...own)
  const withPort = /^(?:\[(.+)\]|([^:]+)):(\d+)$/.exec(word)
  if (withPort != null) {
    const match = addressMatch(withPort[1] ?? withPort[2])
    if (match != null) return both([exact(sides(match)), portTest(Number(withPort[3]))])
  }
  const match = addressMatch(word)
  // An address can also be in the text, such as in the answer to a question for a name
  if (match != null) return word.includes('/') ? exact(sides(match)) : either([exact(sides(match)), hasText(word)])
  if (MAC.test(word)) return either([exact(sides((name) => name === macText(word))), macField(macText(word))])
  if (/^\d{1,3}\.(?:\d{1,3}\.){0,2}$/.test(word)) return exact(sides((name) => name.startsWith(word)))
  if (/^\d+$/.test(word) && isPort(Number(word))) return either([portTest(Number(word)), wholeWord(word)])
  return hasText(word)
}
const macField = (mac: string): Test => ({ quick: (index, i) => index.packets.length[i] === 0 ? false : undefined, full: (p) => ['eth.src', 'eth.dst'].some((id) => p.fields(filterField(id) as FilterField).some((f) => f.value === mac)) })
/** "404" is in "Answers 404 Not Found", but not in "14041 bytes". */
function wholeWord(word: string): Test {
  const has = new RegExp(`(?<![\\d.,:])${word}(?![\\d:]|[.,]\\d)`)
  return { quick: () => undefined, full: (p) => has.test(infoOf(p.index, p.i, p.open.d)) }
}

/** Every word has to fit. "-dns" leaves packets out, and quotes keep words together. */
function simple(text: string): Test {
  const words = [...text.matchAll(/(-?)(?:"([^"]*)"?|(\S+))/g)]
  const tests: Test[] = []
  for (let i = 0; i < words.length; i++) {
    const [, minus, quoted, word] = words[i] as Array<string | undefined>
    const next = words[i + 1]?.[3]
    let test: Test | null = null
    if (quoted != null) test = quoted === '' ? null : hasText(quoted)
    else if (word?.toLowerCase() === 'port' && /^\d+$/.test(next ?? '') && isPort(Number(next))) {
      test = portTest(Number(next))
      i++
    } else if (word != null) test = wordTest(word)
    if (test != null) tests.push(minus === '-' ? not(test) : test)
  }
  return both(tests)
}

// ---------------------------------------------------------------------------
// Expressions
// ---------------------------------------------------------------------------

interface Token {
  kind: 'word' | 'text' | 'sign' | 'end'
  text: string
  at: number
  length: number
}
const SIGNS = /^(?:&&|\|\||===|!==|==|!=|~=|<=|>=|[<>!(){},~])/
/** Words that mean a sign. */
const SPELLED: Readonly<Record<string, string>> = { and: '&&', or: '||', not: '!', eq: '==', ne: '!=', gt: '>', lt: '<', ge: '>=', le: '<=', any_eq: '==', all_ne: '!=', any_ne: '~=' }
const COMPARES = ['==', '!=', '~=', '<', '>', '<=', '>=', 'contains', 'matches', '~', 'in'] as const

function tokens(text: string): Token[] {
  const all: Token[] = []
  for (let at = 0; at < text.length; ) {
    const rest = text.slice(at)
    const space = /^\s+/.exec(rest)?.[0].length ?? 0
    if (space > 0) {
      at += space
      continue
    }
    const quoted = /^r?"((?:[^"\\]|\\.)*)"/s.exec(rest)
    const sign = SIGNS.exec(rest)?.[0]
    if (quoted != null) {
      const isRaw = rest.startsWith('r')
      all.push({ kind: 'text', text: isRaw ? quoted[1] : quoted[1].replace(/\\(["\\])/g, '$1'), at, length: quoted[0].length })
      at += quoted[0].length
    } else if (rest.startsWith('"')) throw new FilterError('The text that starts here has no closing quote.', at, rest.length)
    else if (sign != null) {
      all.push({ kind: 'sign', text: sign, at, length: sign.length })
      at += sign.length
    } else {
      const word = (/^[^\s"&|=!<>(){},~]+/.exec(rest)?.[0] ?? rest[0])
      if (word === '&') throw new FilterError('Shopfloor doesn’t compare single bits. Write “&&” for “and”, or use a field such as tcp.flags.syn.', at, 1)
      if (/^[|=]$/.test(word)) throw new FilterError(`“${word}” means nothing by itself. Write “${{ '|': '||', '=': '==' }[word]}”.`, at, 1)
      const own = SPELLED[word.toLowerCase()] as string | undefined
      all.push({ kind: own != null ? 'sign' : 'word', text: own ?? word, at, length: word.length })
      at += word.length
    }
  }
  return all
}

/** Whether somebody means an expression, and not simple words. */
export function isExpression(text: string): boolean {
  const plain = text.replace(/"[^"]*"?/g, '""')
  if (/[=!<>(){}~]|&&|\|\|/.test(plain)) return true
  if (plain.split(/\s+/).some((word) => word.includes('.') && filterField(word) != null)) return true
  if (!/(?:^|\s)(?:and|or|not|contains|matches|in|eq|ne|gt|lt|ge|le)(?:\s|$)/i.test(plain)) return false
  try {
    new Parser(text).parse()
    return true
  } catch {
    return false
  }
}

class Parser {
  private readonly all: Token[]
  private i = 0
  constructor(private readonly text: string) {
    this.all = tokens(text)
  }
  private get now(): Token {
    return this.all[this.i] ?? { kind: 'end', text: '', at: this.text.length, length: 0 }
  }
  private take(sign: string): boolean {
    if (this.now.kind !== 'sign' || this.now.text !== sign) return false
    this.i++
    return true
  }

  parse(): Test {
    const test = this.any()
    const { now } = this
    if (now.kind !== 'end') throw new FilterError(now.text === ')' ? 'This bracket closes nothing.' : `“${this.text.slice(now.at, now.at + now.length)}” doesn’t fit here. Put “and” or “or” before it.`, now.at, now.length)
    return test
  }
  private any(): Test {
    const tests = [this.every()]
    while (this.take('||')) tests.push(this.every())
    return tests.length === 1 ? tests[0] : either(tests)
  }
  private every(): Test {
    const tests = [this.one()]
    while (this.take('&&')) tests.push(this.one())
    return tests.length === 1 ? tests[0] : both(tests)
  }
  private one(): Test {
    if (this.take('!')) return not(this.one())
    const start = this.now
    if (this.take('(')) {
      const test = this.any()
      if (!this.take(')')) throw new FilterError('This bracket is never closed.', start.at, start.length)
      return test
    }
    if (start.kind !== 'word') throw new FilterError(start.kind === 'end' ? 'The expression stops too early. A field such as ip.addr or a protocol comes next.' : `A field such as ip.addr or a protocol belongs here, and not “${this.text.slice(start.at, start.at + start.length)}”.`, start.at, start.length)
    this.i++
    const field = filterField(start.text)
    const protocols = PROTOCOLS.filter((p) => p.id === start.text.toLowerCase() || (p.id === 'null' && start.text.toLowerCase() === 'loop')).map((p) => p.id)
    const compare = this.now
    const isCompare = COMPARES.some((c) => c === compare.text.toLowerCase()) && (compare.kind === 'sign' || compare.kind === 'word')
    if (field == null) {
      if (protocols.length === 0) throw unknownField(start)
      if (isCompare) throw new FilterError(`“${start.text}” is a protocol. To compare something of it, name the field, such as ${FILTER_FIELDS.find((f) => f.id.startsWith(`${start.text.toLowerCase()}.`))?.id ?? 'ip.addr'}.`, start.at, start.length)
      return hasProtocol(...protocols)
    }
    if (!isCompare) return isThere(field)
    this.i++
    if (compare.text.toLowerCase() === 'in') return this.oneOf(field)
    const value = this.now
    if (value.kind !== 'word' && value.kind !== 'text') throw new FilterError(`A value to compare ${field.id} with is missing.`, value.kind === 'end' ? compare.at : value.at, value.kind === 'end' ? compare.length : value.length)
    this.i++
    return compared(field, compare, value)
  }

  /** `in {80, 443, 8000..8010}` */
  private oneOf(field: FilterField): Test {
    const start = this.now
    if (!this.take('{')) throw new FilterError('After “in” comes a list, such as {80, 443, 8000..8010}.', start.at, start.length)
    const tests: Test[] = []
    while (!this.take('}')) {
      if (tests.length > 0) this.take(',')
      const value = this.now
      if (value.kind !== 'word' && value.kind !== 'text') throw new FilterError(value.kind === 'end' ? 'This list is never closed.' : 'A value belongs here.', value.kind === 'end' ? start.at : value.at, 1)
      this.i++
      const range = value.kind === 'word' && field.kind === 'number' ? /^(.+)\.\.(.+)$/.exec(value.text) : null
      const part = (text: string): Token => ({ ...value, text })
      if (range != null) {
        const [least, most] = [matcher(field, '>=', part(range[1])), matcher(field, '<=', part(range[2]))]
        // Both ends have to hold for the same value
        tests.push(fitting(field, (v) => least(v) && most(v)))
      } else tests.push(compared(field, part('=='), value))
    }
    if (tests.length === 0) throw new FilterError('This list is empty.', start.at, 1)
    return either(tests)
  }
}

/** How many letters have to change to make one word the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}
/** Names of Wireshark that Shopfloor has in another form. */
const INSTEAD: Readonly<Record<string, string>> = { 'tcp.seq': 'tcp.seq_raw', 'tcp.ack': 'tcp.ack_raw', 'tcp.window_size': 'tcp.window_size_value', 'frame.time': 'frame.time_relative' }
function unknownField({ text, at, length }: Token): FilterError {
  const word = text.toLowerCase()
  const names = [...FILTER_FIELDS.map((f) => f.id), ...PROTOCOLS.map((p) => p.id as string)]
  const near = INSTEAD[word] as string | undefined ?? names.map((id) => ({ id, far: distance(word, id.toLowerCase()) })).sort((x, y) => x.far - y.far).find(({ id, far }) => far <= Math.max(1, Math.floor(id.length / 4)))?.id
  return new FilterError(`Shopfloor doesn’t know a field “${text}”.${near != null ? ` Did you mean ${near}?` : ''}`, at, length)
}

/** Everything that the index knows of a field without opening the packet, or null when it knows nothing. */
function known(id: string): ((index: CaptureIndex, i: number, streams: Streams) => number | null) | null {
  switch (id) {
    case 'frame.number': return (_, i) => i + 1
    case 'frame.time_relative': return ({ packets }, i) => packets.time[i] / 1e9
    case 'frame.time_delta': return ({ packets }, i) => (i === 0 ? 0 : (packets.time[i] - packets.time[i - 1]) / 1e9)
    case 'frame.len': return ({ packets }, i) => packets.full[i]
    case 'frame.cap_len': return ({ packets }, i) => packets.length[i]
    case 'tcp.stream': return (index, i, s) => (kindOf(index, i) === 'tcp' ? s.of(index.packets.talk[i]) : null)
    case 'udp.stream': return (index, i, s) => (kindOf(index, i) === 'udp' ? s.of(index.packets.talk[i]) : null)
    default: return null
  }
}
/** Fields that stand for two others. */
const EITHER: Readonly<Record<string, string[]>> = { 'ip.addr': ['ip.src', 'ip.dst'], 'ipv6.addr': ['ipv6.src', 'ipv6.dst'], 'eth.addr': ['eth.src', 'eth.dst'], 'tcp.port': ['tcp.srcport', 'tcp.dstport'], 'udp.port': ['udp.srcport', 'udp.dstport'] }

function valuesOf(p: Subject, field: FilterField): Array<Field['value']> {
  const parts = EITHER[field.id] as string[] | undefined
  if (parts != null) return parts.flatMap((id) => p.fields(filterField(id) as FilterField)).map((f) => f.value)
  const own = known(field.id)?.(p.index, p.i, p.streams)
  if (own != null) return [own]
  switch (field.id) {
    case 'frame.interface_name': return [p.index.cards[p.index.packets.card[p.i]].name ?? []].flat()
    case 'tcp.len': return p.open.d.tcp != null ? [p.open.d.payload?.full ?? 0] : []
    case 'http.request': return p.fields(filterField('http.request.method') as FilterField).map(() => true)
    case 'http.response': return p.fields(filterField('http.response.code') as FilterField).map(() => true)
    case 'tcp.analysis.flags': return p.index.packets.notes[p.i] & ALL_NOTES ? [true] : []
    default: {
      const note = NOTES.findIndex((n) => n.filter === field.id)
      if (note >= 0) return p.index.packets.notes[p.i] & (1 << note) ? [true] : []
      return p.fields(field).map((f) => f.value)
    }
  }
}
const ALL_NOTES = (1 << NOTES.length) - 1

const FLAGS: Readonly<Record<string, number>> = { 'tcp.flags.fin': 1, 'tcp.flags.syn': 2, 'tcp.flags.reset': 4, 'tcp.flags.push': 8, 'tcp.flags.ack': 16, 'tcp.flags.urg': 32, 'tcp.flags.ece': 64, 'tcp.flags.cwr': 128 }

function isThere(field: FilterField): Test {
  const full = (p: Subject): boolean => valuesOf(p, field).length > 0
  if (known(field.id) != null) return exact((index, i, s) => known(field.id)?.(index, i, s) != null)
  const note = NOTES.findIndex((n) => n.filter === field.id)
  const bits = field.id === 'tcp.analysis.flags' ? ALL_NOTES : note >= 0 ? 1 << note : 0
  if (bits !== 0) return exact(({ packets }, i) => (packets.notes[i] & bits) !== 0)
  const may = field.in.includes('*') ? () => true : mayHave(field.in)
  return { quick: (index, i) => (may(index, i) ? undefined : false), full }
}

/** Any value has to fit. With `!=`, all of them, which is how Wireshark 4 does it. */
function compared(field: FilterField, compare: Token, value: Token): Test {
  const name = compare.text.toLowerCase()
  const isAll = name === '!='
  return fitting(field, matcher(field, name, value), isAll)
}
function fitting(field: FilterField, fits: (v: Field['value']) => boolean, isAll = false): Test {
  const full = (p: Subject): boolean => {
    const values = valuesOf(p, field)
    return values.length > 0 && (isAll ? values.every(fits) : values.some(fits))
  }
  const own = known(field.id)
  if (own != null) {
    return exact((index, i, s) => {
      const is = own(index, i, s)
      return is != null && fits(is)
    })
  }
  const may = field.in.includes('*') ? () => true : mayHave(field.in)
  const flag = FLAGS[field.id] as number | undefined
  if (flag != null) return { quick: (index, i) => (isTunneled(index, i) ? undefined : kindOf(index, i) === 'tcp' && fits((index.packets.flags[i] & flag) !== 0)), full }
  // Ports and addresses are in the index, unless there is a packet inside the packet
  const parts = /^(?:tcp|udp)\.(?:src|dst)?port$|^ip(?:v6)?\.(?:src|dst|addr)$/.test(field.id) ? { from: !/dst/.test(field.id), to: !/src/.test(field.id) } : null
  if (parts != null) {
    const isPortField = field.id.endsWith('port')
    let names: { index: CaptureIndex; fit: Uint8Array } | null = null
    return {
      quick: (index, i) => {
        if (isTunneled(index, i)) return undefined
        if (!may(index, i)) return false
        const { packets } = index
        if (isPortField) {
          if (kindOf(index, i) !== field.in[0]) return false
          const [a, b] = [!parts.from || fits(packets.fromPort[i]), !parts.to || fits(packets.toPort[i])]
          return isAll ? a && b : (parts.from && a) || (parts.to && b)
        }
        const v6 = field.id.startsWith('ipv6')
        // 0: another kind of address, 1: doesn't fit, 2: fits
        if (names?.index !== index) names = { index, fit: Uint8Array.from(index.names, (n) => (addressBits(n)?.size !== (v6 ? 128 : 32) ? 0 : fits(n) ? 2 : 1)) }
        const [a, b] = [parts.from ? names.fit[packets.from[i]] : -1, parts.to ? names.fit[packets.to[i]] : -1]
        if (a === 0 || b === 0) return false
        return isAll ? a !== 1 && b !== 1 : a === 2 || b === 2
      },
      full
    }
  }
  return { quick: (index, i) => (may(index, i) ? undefined : false), full }
}

function matcher(field: FilterField, compare: string, value: Token): (v: Field['value']) => boolean {
  const { text } = value
  const wrong = (what: string): FilterError => new FilterError(`“${text}” is not ${what}, and ${field.id} is compared with one.`, value.at, value.length)
  const unfit = (): FilterError => new FilterError(`“${compare}” doesn’t work with ${field.id}. Use == or !=.`, value.at, value.length)
  if (compare === 'matches' || compare === '~') {
    let pattern: RegExp
    try {
      pattern = new RegExp(text.replace(/^\(\?i\)/, ''), 'i')
    } catch {
      throw new FilterError(`“${text}” is not a pattern that can be searched for.`, value.at, value.length)
    }
    return (v) => pattern.test(String(v))
  }
  if (compare === 'contains') return (v) => String(v).includes(text)
  switch (field.kind) {
    case 'number': {
      const wanted = /^(?:0x[0-9a-f]+|-?\d+(?:\.\d+)?)$/i.test(text) ? Number(text) : NaN
      if (Number.isNaN(wanted)) throw wrong('a number')
      return order(compare, (v) => Number(v) - wanted)
    }
    case 'yes-no': {
      const wanted = /^(?:1|true|yes)$/i.test(text) ? true : /^(?:0|false|no)$/i.test(text) ? false : null
      if (wanted == null) throw new FilterError(`${field.id} is true or false, and not “${text}”.`, value.at, value.length)
      if (!isEquality(compare)) throw unfit()
      return (v) => (compare === '==') === (v === wanted)
    }
    case 'address': {
      const match = addressMatch(text)
      if (match == null) throw wrong('an address')
      if (!isEquality(compare)) throw unfit()
      return (v) => (compare === '==') === match(String(v))
    }
    case 'mac': {
      if (!MAC.test(text)) throw wrong('a hardware address, such as 02:00:00:00:00:01')
      return order(compare, (v) => compareText(String(v), macText(text)))
    }
    case 'bytes': {
      const wanted = text.toLowerCase().replace(/[:.-]|^0x/g, '')
      return order(compare, (v) => compareText(String(v), wanted))
    }
    default: return order(compare, (v) => compareText(String(v), text))
  }
}
const isEquality = (compare: string): boolean => ['==', '!=', '~='].includes(compare)
const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
function order(compare: string, difference: (v: Field['value']) => number): (v: Field['value']) => boolean {
  switch (compare) {
    case '==': return (v) => difference(v) === 0
    case '!=':
    case '~=': return (v) => difference(v) !== 0
    case '<': return (v) => difference(v) < 0
    case '>': return (v) => difference(v) > 0
    case '<=': return (v) => difference(v) <= 0
    default: return (v) => difference(v) >= 0
  }
}

/** Null when everything fits. */
export function readFilter(text: string): Test | null {
  if (text.trim() === '') return null
  return isExpression(text) ? new Parser(text).parse() : simple(text.trim())
}
/** Finds out whether one packet after the other fits. */
export function packetTest(index: CaptureIndex, test: Test): (i: number) => boolean {
  const streams = new Streams(index)
  return (i) => test.quick(index, i, streams) ?? test.full(new Subject(index, i, streams))
}

// ---------------------------------------------------------------------------
// Completion
// ---------------------------------------------------------------------------

export interface Suggestion {
  /** What to write in place of the word at the cursor. */
  text: string
  about: string
}

const SYMBOLS: ReadonlyArray<{ text: string; about: string; for?: string[] }> = [
  { text: '==', about: 'Is' },
  { text: '!=', about: 'Is not' },
  { text: '>', about: 'More than', for: ['number'] },
  { text: '<', about: 'Less than', for: ['number'] },
  { text: 'contains', about: 'Has this text in it', for: ['text'] },
  { text: 'matches', about: 'Fits a pattern', for: ['text'] },
  { text: 'in', about: 'Is one of a list, such as {80, 443}', for: ['number', 'address'] }
]

/** What the word at the cursor could become. `from` and `to` are where that word is. */
export function complete(text: string, cursor: number): { from: number; to: number; all: Suggestion[] } {
  const before = text.slice(0, cursor)
  const none = { from: cursor, to: cursor, all: [] }
  // Inside of quotes nothing is known
  if ((before.match(/"/g)?.length ?? 0) % 2 === 1) return none
  const word = /[\w.]*$/.exec(before)?.[0] ?? ''
  const from = cursor - word.length
  const to = cursor + (/^[\w.]*/.exec(text.slice(cursor))?.[0].length ?? 0)
  const last = /(\S+)\s+$/.exec(before.slice(0, from))?.[1]
  const lastField = last != null ? filterField(last) : undefined
  if (lastField != null) return { from, to, all: SYMBOLS.filter((s) => (s.for == null || s.for.includes(lastField.kind)) && s.text.startsWith(word) && s.text !== word) }
  if (word === '' || /(?:[=<>~]|\b(?:contains|matches|in|eq|ne|gt|lt|ge|le))\s*$/i.test(before.slice(0, from))) return none
  const start = word.toLowerCase()
  const options: Suggestion[] = [...PROTOCOLS.filter((p) => p.id !== 'data').map((p) => ({ text: p.id, about: p.about })), ...FILTER_FIELDS.map((f) => ({ text: f.id, about: f.about }))]
  const rank = ({ text: t }: Suggestion): number => (t === start ? 0 : t.startsWith(start) ? 1 : t.split('.').some((p) => p.startsWith(start)) ? 2 : 3)
  const found = options.map((s) => ({ s, r: rank(s) })).filter(({ r }) => r < 3).sort((x, y) => x.r - y.r || x.s.text.split('.').length - y.s.text.split('.').length)
  return { from, to, all: found.map(({ s }) => s).filter((s) => s.text !== word).slice(0, 8) }
}

/** An expression for one field of a packet, or null when it can't be asked for. */
export function expressionFor({ id, value }: Pick<Field, 'id' | 'value'>): string | null {
  const field = id != null ? filterField(id) : undefined
  if (field == null) return null
  const text = String(value)
  if (field.kind === 'text' || (field.kind === 'bytes' && text === '')) return `${field.id} == "${text.replace(/["\\]/g, '\\$&')}"`
  return text.endsWith('…') ? null : `${field.id} == ${text}`
}
