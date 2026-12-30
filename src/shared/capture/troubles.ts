import { ALERTS } from './apps/tls'
import type { CaptureIndex, Talk } from './index-file'
import { NOTES } from './tcp-notes'

// ---------------------------------------------------------------------------
// What went wrong in a conversation, in words that a person can act on.
// ---------------------------------------------------------------------------

export interface Trouble {
  id: 'refused' | 'no-answer' | 'handshake' | 'broken-off' | 'slow' | 'repeats' | 'missing' | 'no-room'
  /** Serious means that it did not work. The rest only made it slower, or can be normal. */
  isSerious: boolean
  text: string
  /** What it means, and where to look next. */
  about: string
  /** The packet that shows it best, counted from 1. */
  no?: number
  /** Or else the notes of that packet, to look for it. */
  bits?: number
}

export const times = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** "0.4 ms", "12 s" or "3 min": as short as it can be. */
export function duration(seconds: number): string {
  const [n, unit] = seconds < 0.001 ? [seconds * 1e6, 'µs'] : seconds < 1 ? [seconds * 1000, 'ms'] : seconds < 120 ? [seconds, 's'] : seconds < 7200 ? [seconds / 60, 'min'] : [seconds / 3600, 'h']
  return `${Number(n.toPrecision(n < 100 ? 2 : 4)).toLocaleString('en-US')} ${unit}`
}

/** An answer that takes longer is felt by people. */
export const SLOW = 1e9

const numbersOf = (...ids: string[]): number[] => ids.map((id) => NOTES.findIndex((n) => n.id === id))
const REPEATS = numbersOf('repeated', 'repeated-fast', 'repeated-needlessly')
const MISSING = numbersOf('gap')
const NO_ROOM = numbersOf('no-room')
const bitsOf = (numbers: number[]): number => numbers.reduce((bits, n) => bits | (1 << n), 0)

const countOf = ({ notes }: Talk, ids: number[]): number => ids.reduce((sum, id) => sum + (notes.get(id) ?? 0), 0)
export const repeatsIn = (talk: Talk): number => countOf(talk, REPEATS)

/** The worst first. */
export function troublesOf(talk: Talk): Trouble[] {
  const [repeats, missing, noRoom] = [REPEATS, MISSING, NO_ROOM].map((ids) => countOf(talk, ids))
  const all: Trouble[] = []
  if (talk.opened === 'refused') all.push({ id: 'refused', isSerious: true, text: 'Refused', about: `The other side is there, but it takes no connections on port ${talk.bPort}. The program there may not be running, may use another port, or a firewall turns this one away.`, no: talk.last + 1 })
  if (talk.opened === 'asked') all.push({ id: 'no-answer', isSerious: true, text: 'No answer', about: 'Nothing came back at all. The address may be wrong, the computer may be off, or a firewall drops what is sent to it.', no: talk.first + 1 })
  if (talk.alert != null) all.push({ id: 'handshake', isSerious: true, text: 'Encryption failed', about: `The two sides could not agree on a protected connection. Reason: ${ALERTS[talk.alert.reason] ?? `number ${talk.alert.reason}`}.`, no: talk.alert.packet + 1 })
  if (talk.ended === 'broken-off' && talk.opened !== 'refused' && talk.alert == null) all.push({ id: 'broken-off', isSerious: false, text: 'Broken off', about: 'One side ended it at once, without saying goodbye. Browsers do that with connections they no longer need, but a program that crashed looks the same.', no: talk.last + 1 })
  if (talk.wait != null && talk.wait.time >= SLOW) all.push({ id: 'slow', isSerious: false, text: `Waited ${duration(talk.wait.time / 1e9)}`, about: 'An answer took this long to start. When packets were not sent again in the meantime, the time went by on the other side and not on the way.', no: talk.wait.packet + 1 })
  if (repeats > 0) all.push({ id: 'repeats', isSerious: false, text: `${times(repeats, 'packet')} sent again`, about: 'Some packets got no confirmation in time, so they were sent again. A few are normal, above all without a cable. Many mean a bad or full connection.', bits: bitsOf(REPEATS) })
  if (missing > 0) all.push({ id: 'missing', isSerious: false, text: `Missing ${times(missing, 'time')}`, about: 'Packets that must have been sent are not in the capture. They were lost before this place, or the computer was too busy to record them.', bits: bitsOf(MISSING) })
  if (noRoom > 0) all.push({ id: 'no-room', isSerious: false, text: `Had to wait ${times(noRoom, 'time')}`, about: 'One side could not take any more for a while. The program there reads what arrives too slowly.', bits: bitsOf(NO_ROOM) })
  return all
}

/** The first packet of a conversation that has one of these notes, counted from 1. */
export function firstWith({ packets, talks }: CaptureIndex, talk: number, bits: number): number | undefined {
  for (let i = talks[talk].first; i <= talks[talk].last; i++) if (packets.talk[i] === talk && (packets.notes[i] & bits) !== 0) return i + 1
  return undefined
}
