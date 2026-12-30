import { describe, expect, it } from 'vitest'
import { Mask } from '../mask'

const VALUE = 'p@ss "word"/+é?&x'
const KEY = `-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0\nBAQEFAASCBKcwggSjAgEAAo\n-----END PRIVATE KEY-----\n`
const mask = new Mask({ 'db/password': VALUE, key: KEY })

describe('keeping secrets out of text', () => {
  it.each([
    ['as it is', VALUE],
    ['in an address', `https://me:${encodeURIComponent(VALUE)}@example.com`],
    ['in JSON', JSON.stringify({ password: VALUE })],
    ['in base64', Buffer.from(VALUE).toString('base64')],
    ['in base64 for an address', Buffer.from(VALUE).toString('base64url')],
    ['in hexadecimal', Buffer.from(VALUE).toString('hex')]
  ])('finds it %s', (_, text) => {
    expect(mask.text(text)).toContain('[secret: db/password]')
    expect(mask.namesIn(text)).toEqual(['db/password'])
  })

  it.each(['me', 'you', 'them'])('finds it after a user name, as curl prints it (%s)', (user) => {
    const text = Buffer.from(`${user}:${VALUE}`).toString('base64')
    const masked = mask.text(text)
    expect(masked).toContain('[secret: db/password]')
    // At most a part of a letter is left on each side
    expect(masked.replace('[secret: db/password]', '').length).toBeLessThan(user.length * 1.4 + 8)
  })

  it('finds each line of a key', () => {
    expect(mask.text('1: MIIEvQIBADANBgkqhkiG9w0\n2: nothing')).toBe('1: [secret: key]\n2: nothing')
    expect(mask.text('-----BEGIN PRIVATE KEY-----')).toBe('-----BEGIN PRIVATE KEY-----')
  })

  it('finds it wherever the text is split', () => {
    const tricky = new Mask({ a: 'abcdab', b: 'dabble' })
    for (const text of ['xx abcdab yy', 'abcdab', 'abcdabble', 'abcdabcdab', 'ab abc dabbl dabble']) {
      for (let one = 0; one <= text.length; one++) {
        for (let two = one; two <= text.length; two++) {
          const pieces = tricky.inPieces()
          const printed = [text.slice(0, one), text.slice(one, two), text.slice(two)].map(pieces.add).join('') + pieces.end()
          expect(printed).not.toMatch(/abcdab|dabble/)
          expect(printed.startsWith(text.slice(0, 2)) || printed.startsWith('[')).toBe(true)
        }
      }
    }
  })

  it('finds it deeper, and leaves everything else', () => {
    expect(mask.all({ a: [1, null, { b: `x${VALUE}` }], [VALUE]: true })).toEqual({ a: [1, null, { b: 'x[secret: db/password]' }], '[secret: db/password]': true })
    expect(new Mask({}).text('same')).toBe('same')
  })
})
