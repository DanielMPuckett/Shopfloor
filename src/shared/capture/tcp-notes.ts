import type { TcpHead } from './decode'
import { ACK, FIN, RST, SYN } from './transport'

// ---------------------------------------------------------------------------
// What goes wrong in a TCP connection: pieces that are sent again, that come
// too late or never, and a side that can't keep up. The rules are the ones
// that the Wireshark user's guide describes under "TCP Analysis", so that
// both programs say the same.
// ---------------------------------------------------------------------------

export const NOTES = [
  { id: 'repeated', filter: 'tcp.analysis.retransmission', name: 'Sent again', isProblem: true },
  { id: 'repeated-fast', filter: 'tcp.analysis.fast_retransmission', name: 'Sent again, because the other side asked', isProblem: true },
  { id: 'repeated-needlessly', filter: 'tcp.analysis.spurious_retransmission', name: 'Sent again, though it had arrived', isProblem: true },
  { id: 'late', filter: 'tcp.analysis.out_of_order', name: 'Came too late', isProblem: true },
  { id: 'gap', filter: 'tcp.analysis.lost_segment', name: 'Something before this is missing', isProblem: true },
  { id: 'gap-confirmed', filter: 'tcp.analysis.ack_lost_segment', name: 'Confirms something that wasn’t recorded', isProblem: false },
  { id: 'asks-again', filter: 'tcp.analysis.duplicate_ack', name: 'Asks again for what is missing', isProblem: true },
  { id: 'full', filter: 'tcp.analysis.window_full', name: 'Fills all the room the other side has', isProblem: false },
  { id: 'no-room', filter: 'tcp.analysis.zero_window', name: 'Has no room for more', isProblem: true },
  { id: 'room-again', filter: 'tcp.analysis.window_update', name: 'Has room again', isProblem: false },
  { id: 'still-there', filter: 'tcp.analysis.keep_alive', name: 'Asks whether the other side is still there', isProblem: false },
  { id: 'still-there-answer', filter: 'tcp.analysis.keep_alive_ack', name: 'Is still there', isProblem: false },
  { id: 'room-asked', filter: 'tcp.analysis.zero_window_probe', name: 'Asks whether there is room', isProblem: false },
  { id: 'room-answer', filter: 'tcp.analysis.zero_window_probe_ack', name: 'Answers whether there is room', isProblem: false },
  { id: 'ports-again', filter: 'tcp.analysis.reused_ports', name: 'Uses the ports of an earlier connection', isProblem: false }
] as const
export type NoteId = (typeof NOTES)[number]['id']
export const noteBit = (id: NoteId): number => 1 << NOTES.findIndex((n) => n.id === id)
export const PROBLEM_BITS = NOTES.reduce((bits, n, i) => (n.isProblem ? bits | (1 << i) : bits), 0)
const [REPEATED, FAST, NEEDLESS, LATE, GAP, GAP_CONFIRMED, ASKS_AGAIN, FULL, NO_ROOM, ROOM_AGAIN, STILL, STILL_ANSWER, ROOM_ASKED, ROOM_ANSWER] = NOTES.map((_, i) => 1 << i)

/** What was last seen of one side. */
export interface TcpSide {
  /** The number its first packet had. */
  start: number | null
  /** The number after everything it sent. */
  next: number | null
  /** When it sent something new last. */
  nextAt: number
  /** What it confirmed last, and when. */
  ack: number | null
  ackAt: number
  window: number | null
  /** The same, as it was written in the packet. */
  given: number | null
  /** The most that the other side can have got from it. */
  most: number | null
  /** The window is counted in this many bytes. */
  scale: number | null
  asksAgain: number
  last: number
}
export const newSide = (): TcpSide => ({ start: null, next: null, nextAt: 0, ack: null, ackAt: 0, window: null, given: null, most: null, scale: null, asksAgain: 0, last: 0 })

/** Numbers start again after four billion, so only their distance counts. */
export const isAfter = (a: number, b: number): boolean => ((a - b) | 0) > 0
const MS = 1e6

/** The notes on a packet. `own` and `other` are what was seen before it, and get updated. `trip` is how long the first answer took, and `isKnown` says that all its bytes were seen before. */
export function noteTcp(p: TcpHead, length: number, at: number, own: TcpSide, other: TcpSide, trip: number | null, isKnown: boolean): number {
  const { seq, ack, flags } = p
  const [isSyn, isFin, isRst] = [SYN, FIN, RST].map((bit) => (flags & bit) !== 0)
  const isPlain = !isSyn && !isFin && !isRst
  const scale = isSyn || own.scale == null || other.scale == null ? 1 : 2 ** own.scale
  const window = p.window * scale
  const end = (seq + length + (isSyn || isFin ? 1 : 0)) >>> 0
  let notes = 0

  if (own.next != null && length === 1 && seq === own.next && other.window === 0) notes |= ROOM_ASKED
  else {
    if (p.window === 0 && isPlain) notes |= NO_ROOM
    if (own.next != null && isAfter(seq, own.next) && !isRst) notes |= GAP
    if (own.next != null && length <= 1 && seq === (own.next - 1) >>> 0 && isPlain) notes |= STILL
    const isEmpty = length === 0 && isPlain && own.window != null && seq === own.next && ack === own.ack
    if (isEmpty && p.window !== 0 && p.window !== own.given) notes |= ROOM_AGAIN
    if (length > 0 && isPlain && other.ack != null && other.window != null && other.scale != null && own.scale != null && (seq + length) >>> 0 === (other.ack + other.window) >>> 0) notes |= FULL
    if (isEmpty && p.window === own.given) {
      if (other.last & ROOM_ASKED && p.window === 0) notes |= ROOM_ANSWER
      else if (other.last & STILL) notes |= STILL_ANSWER
      else if (p.window !== 0) {
        notes |= ASKS_AGAIN
        own.asksAgain++
      }
    }
  }
  if (flags & ACK && other.most != null && isAfter(ack, other.most)) {
    notes |= GAP_CONFIRMED
    // From here on, what was missed counts as sent
    other.most = ack
  }
  if ((length > 0 || isSyn || isFin) && !(notes & STILL) && own.next != null && isAfter(own.next, seq)) {
    const isOld = length > 0 && other.ack != null && !isAfter(end, other.ack)
    const quick = trip ?? 3 * MS
    if (isOld) notes |= NEEDLESS
    else if (other.asksAgain >= 2 && other.ack === seq && at - other.ackAt < 20 * MS) notes |= FAST
    else if (at - own.nextAt < quick && !isKnown) notes |= LATE
    else notes |= REPEATED
  }

  own.start ??= seq
  if (isSyn) own.scale = p.scale ?? null
  if (own.next == null || isAfter(end, own.next)) {
    if (!(notes & ROOM_ASKED)) {
      own.next = end
      own.nextAt = at
      if (own.most == null || isAfter(end, own.most)) own.most = end
    }
  }
  if (flags & ACK) {
    if (own.ack !== ack) own.asksAgain = 0
    own.ack = ack
    own.ackAt = at
  }
  if (!isRst) {
    own.window = window
    own.given = p.window
  }
  own.last = notes
  return notes
}
