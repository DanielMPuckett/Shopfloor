import { Bytes, CutOffError } from '../bytes'

/**
 * Finds where messages end in what one side of a TCP connection sends. It gets the bytes in order, in pieces
 * of any size, and starts again for each message.
 */
export interface Framer {
  /** How many of these bytes still belong to the message when it ends in them, or null when it goes on. */
  feed: (piece: Uint8Array) => number | null
}
/** What a message can depend on, for one connection. */
export interface TalkState {
  /** The ways of the HTTP requests that have no answer yet. */
  asked: string[]
  /** Set when both sides change to another protocol. */
  changedTo?: string
}
/** Thrown when these can't be the start of a message, so that they are shown as they are. */
export class NotAMessage extends Error {}

/** Longer than any message that Shopfloor takes apart. A longer one is damaged, or something else. */
const LONGEST = 16 * 1024 * 1024

/** For messages that tell their length in their first bytes. `total` gives null when it needs more of them. */
export const byLength =
  (total: (b: Bytes) => number | null) =>
  (): Framer => {
    let head = new Uint8Array(0)
    let need: number | null = null
    let seen = 0
    return {
      feed: (piece) => {
        if (need == null) {
          const all = new Uint8Array(Math.min(64, head.length + piece.length))
          all.set(head)
          all.set(piece.subarray(0, all.length - head.length), head.length)
          head = all
          try {
            need = total(new Bytes(all))
          } catch (err) {
            if (!(err instanceof CutOffError)) throw err
          }
          if (need != null && (need <= 0 || need > LONGEST)) throw new NotAMessage()
        }
        if (need == null || seen + piece.length < need) {
          seen += piece.length
          return null
        }
        return need - seen
      }
    }
  }
