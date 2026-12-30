import { SHORTEST_VALUE } from '../../shared/vault'

/** A program can print a secret in another way of writing. These are the ones that common programs use. */
function waysToWrite(value: string): string[] {
  const whole = [value, value.trim()]
  // A log shows one line at a time. The first and last line of a key are the same for everybody.
  const lines = value.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length >= 8 && !line.startsWith('-----'))
  const base64 = whole.flatMap((text) =>
    [0, 1, 2].map((before) => {
      // In the middle of something longer, such as "user:password", it starts at one of three places
      const written = Buffer.concat([Buffer.alloc(before), Buffer.from(text)]).toString('base64').replace(/=+$/, '')
      const bits = (before + Buffer.byteLength(text)) * 8
      return written.slice(Math.ceil((before * 8) / 6), Math.floor(bits / 6))
    })
  )
  const others = [...base64, ...base64.map((text) => text.replaceAll('+', '-').replaceAll('/', '_'))].filter((text) => text.length >= 6)
  return [...whole, ...lines, JSON.stringify(value).slice(1, -1), encodeURIComponent(value), encodeURI(value), Buffer.from(value).toString('hex'), ...others].filter((text) => text.length >= SHORTEST_VALUE)
}

const literally = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')

/** Takes the values of secrets out of text, and leaves their names. */
export class Mask {
  private readonly names = new Map<string, string>()
  private readonly found: RegExp | null

  /** The values, by the name to show for each. */
  constructor(secrets: Record<string, string>) {
    for (const [name, value] of Object.entries(secrets)) for (const text of waysToWrite(value)) if (!this.names.has(text)) this.names.set(text, name)
    // The longest first, or a part of a secret would be taken for all of it
    const texts = [...this.names.keys()].sort((a, b) => b.length - a.length)
    this.found = texts.length > 0 ? new RegExp(texts.map(literally).join('|'), 'g') : null
  }

  text(text: string): string {
    return this.found == null ? text : text.replace(this.found, (value) => `[secret: ${this.names.get(value)}]`)
  }

  /** The names of the secrets in it. */
  namesIn(text: string): string[] {
    return this.found == null ? [] : [...new Set([...text.matchAll(this.found)].map(([value]) => this.names.get(value) ?? ''))]
  }

  /** Every way to write a value, for looking in files. */
  get values(): ReadonlyMap<string, string> {
    return this.names
  }

  /** All text in it, also deeper. */
  all<T>(value: T): T {
    if (typeof value === 'string') return this.text(value) as T
    if (Array.isArray(value)) return value.map((item: unknown) => this.all(item)) as T
    if (value != null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [this.text(key), this.all(item as unknown)])) as T
    return value
  }

  /** For text that comes in pieces: keeps the end back while it could be the start of a secret. */
  inPieces(): { add: (piece: string) => string; end: () => string } {
    let kept = ''
    const give = (upTo: number): string => {
      const text = kept.slice(0, upTo)
      kept = kept.slice(upTo)
      return this.text(text)
    }
    return {
      add: (piece) => {
        kept += piece
        const cut = kept.length - this.startAtEnd(kept)
        // The end of a whole value can look like the start of another
        const across = this.found == null ? undefined : [...kept.matchAll(this.found)].find((match) => match.index < cut && match.index + match[0].length > cut)
        return give(across != null ? across.index + across[0].length : cut)
      },
      end: () => give(kept.length)
    }
  }

  /** How many characters at the end could be the start of a value that isn't complete yet. */
  private startAtEnd(text: string): number {
    let most = 0
    for (const value of this.names.keys()) {
      for (let length = Math.min(value.length - 1, text.length); length > most; length--) {
        if (text.endsWith(value.slice(0, length))) {
          most = length
          break
        }
      }
    }
    return most
  }
}
