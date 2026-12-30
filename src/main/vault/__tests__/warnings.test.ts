import { Socket } from 'net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StoredSecret } from '../../../shared/vault'
import { findWarnings } from '../warnings'

const NOW = Date.parse('2026-12-30T12:00:00Z')
const DAY = 86_400_000
const GOOD = 'vK7m-Qw2xRt9_Lp4sZb8.Hd'
const secret = (name: string, fields: Record<string, string>, more: Partial<StoredSecret> = {}): StoredSecret => ({
  id: name, name, kind: 'login', fields, createdAt: 0, changedAt: NOW, secretChangedAt: NOW, ...more
})
const found = async (secrets: StoredSecret[], dismissed: Parameters<typeof findWarnings>[1] = []): Promise<string[]> =>
  (await findWarnings(secrets, dismissed, NOW)).filter((w) => !w.dismissed).map((w) => `${w.secretId} ${w.kind}: ${w.reason}`)

afterEach(() => vi.restoreAllMocks())

describe('warnings', () => {
  it('says why a password is weak, without showing it', async () => {
    const [common, own] = await found([
      secret('mail', { password: 'password1' }),
      secret('marmot-shop', { username: 'hazelnut@example.com', password: 'hazelnut2026' }),
      secret('good', { password: GOOD })
    ])
    expect(common).toMatch(/^mail weak: Can be guessed in less than a second\. .*common/i)
    expect(common).not.toContain('password1')
    expect(own).toMatch(/^marmot-shop weak: /)
    expect(own).not.toContain('hazelnut')
    expect(await found([secret('good', { password: GOOD })])).toEqual([])
  })

  it('finds the same value in different kinds of secrets', async () => {
    expect(await found([secret('a', { password: GOOD }), secret('b', { value: GOOD }, { kind: 'key' }), secret('c', { passphrase: GOOD, 'private-key': 'x' }, { kind: 'certificate' })])).toEqual([
      'a reused: The same as b, c.',
      'b reused: The same as a, c.',
      'c reused: The same as a, b.'
    ])
  })

  it('finds what was not changed for more than a year', async () => {
    expect(await found([secret('new', { password: GOOD }, { secretChangedAt: NOW - 365 * DAY }), secret('old', { password: `${GOOD}2` }, { secretChangedAt: NOW - 800 * DAY })])).toEqual(['old old: Not changed for over 2 years.'])
  })

  it('leaves notes, private keys and empty fields alone', async () => {
    const long = { secretChangedAt: 0 }
    expect(await found([secret('n', { text: 'abc' }, { kind: 'note', ...long }), secret('n2', { text: 'abc' }, { kind: 'note' }), secret('c', { 'private-key': 'abc' }, { kind: 'certificate', ...long })])).toEqual([])
  })

  it('warns again when one more secret has the dismissed password', async () => {
    const two = [secret('a', { password: GOOD }), secret('b', { password: GOOD })]
    const dismissed = [{ secretId: 'a', kind: 'reused' as const, others: ['b'] }]
    expect(await found(two, dismissed)).toEqual(['b reused: The same as a.'])
    expect(await found([...two, secret('c', { password: GOOD })], dismissed)).toHaveLength(3)
  })

  it('sends nothing anywhere', async () => {
    const connect = vi.spyOn(Socket.prototype, 'connect')
    const fetched = vi.spyOn(globalThis, 'fetch')
    await found([secret('mail', { password: 'password1' }), secret('shop', { password: 'password1' })])
    expect(connect).not.toHaveBeenCalled()
    expect(fetched).not.toHaveBeenCalled()
  })
})
