import type { Talk } from './index-file'
import { NOTES } from './tcp-notes'

// ---------------------------------------------------------------------------
// What went wrong in a conversation, in words that a person can act on.
// ---------------------------------------------------------------------------

export interface Trouble {
  id: 'refused' | 'no-answer' | 'broken-off' | 'repeats' | 'missing' | 'no-room'
  /** Serious means that it did not work. The rest only made it slower, or can be normal. */
  isSerious: boolean
  text: string
}

export const times = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

const numbersOf = (...ids: string[]): number[] => ids.map((id) => NOTES.findIndex((n) => n.id === id))
const REPEATS = numbersOf('repeated', 'repeated-fast', 'repeated-needlessly')
const MISSING = numbersOf('gap')
const NO_ROOM = numbersOf('no-room')

export const repeatsIn = (talk: Talk): number => countOf(talk, REPEATS)
const countOf = ({ notes }: Talk, ids: number[]): number => ids.reduce((sum, id) => sum + (notes.get(id) ?? 0), 0)

/** The worst first. */
export function troublesOf(talk: Talk): Trouble[] {
  const [repeats, missing, noRoom] = [REPEATS, MISSING, NO_ROOM].map((ids) => countOf(talk, ids))
  return [
    ...(talk.opened === 'refused' ? [{ id: 'refused', isSerious: true, text: 'Refused' } as const] : []),
    ...(talk.opened === 'asked' ? [{ id: 'no-answer', isSerious: true, text: 'No answer' } as const] : []),
    ...(talk.ended === 'broken-off' && talk.opened !== 'refused' ? [{ id: 'broken-off', isSerious: false, text: 'Broken off' } as const] : []),
    ...(repeats > 0 ? [{ id: 'repeats', isSerious: false, text: `${times(repeats, 'packet')} sent again` } as const] : []),
    ...(missing > 0 ? [{ id: 'missing', isSerious: false, text: `Something missing ${times(missing, 'time')}` } as const] : []),
    ...(noRoom > 0 ? [{ id: 'no-room', isSerious: false, text: `Had to wait ${times(noRoom, 'time')}` } as const] : [])
  ]
}
