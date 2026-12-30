import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearCredential, loadCredential, saveCredential } from '../providers/keychain'

const h = vi.hoisted(() => ({ home: '', available: true, newerKey: false, backend: 'gnome_libsecret' }))
vi.mock('os', async (original) => ({ ...(await original<typeof import('os')>()), homedir: () => h.home }))
vi.mock('electron', () => ({
  safeStorage: {
    getSelectedStorageBackend: () => h.backend,
    isAsyncEncryptionAvailable: async () => h.available,
    encryptStringAsync: async (text: string) => Buffer.from(`locked:${text}`),
    decryptStringAsync: async (data: Buffer) => {
      const text = data.toString()
      if (!/^(locked|old):/.test(text)) throw new Error('cannot decrypt')
      return { result: text.replace(/^\w+:/, ''), shouldReEncrypt: h.newerKey }
    }
  }
}))

const file = (): string => join(h.home, '.shopfloor', 'credentials.json')
const stored = (): Record<string, string> => JSON.parse(readFileSync(file(), 'utf8')) as Record<string, string>
const hex = (text: string): string => Buffer.from(text).toString('hex')

beforeEach(() => {
  h.home = mkdtempSync(join(tmpdir(), 'shopfloor-keychain-'))
  h.available = true
  h.newerKey = false
  h.backend = 'gnome_libsecret'
})
afterEach(() => rmSync(h.home, { recursive: true, force: true, maxRetries: 5 }))

describe('saved keys', () => {
  it('are stored encrypted, each on its own, and can be removed', async () => {
    await Promise.all([saveCredential('a', 'one'), saveCredential('b', 'two')])
    expect(stored()).toEqual({ a: hex('locked:one'), b: hex('locked:two') })
    expect(await loadCredential('a')).toBe('one')
    clearCredential('a')
    expect(await loadCredential('a')).toBeNull()
    expect(await loadCredential('b')).toBe('two')
  })

  it('are encrypted again when the system has a newer key', async () => {
    mkdirSync(join(h.home, '.shopfloor'))
    writeFileSync(file(), JSON.stringify({ a: hex('old:one') }))
    expect(await loadCredential('a')).toBe('one')
    expect(stored()).toEqual({ a: hex('old:one') })
    h.newerKey = true
    expect(await loadCredential('a')).toBe('one')
    expect(stored()).toEqual({ a: hex('locked:one') })
  })

  it('are never written unprotected, and an unreadable one counts as missing', async () => {
    await saveCredential('a', 'one')
    h.available = false
    await expect(saveCredential('a', 'two')).rejects.toThrow('encryption not available')
    expect(await loadCredential('a')).toBeNull()
    h.available = true
    writeFileSync(file(), JSON.stringify({ a: hex('damaged') }))
    expect(await loadCredential('a')).toBeNull()
  })

  it.runIf(process.platform === 'linux')('are refused on Linux without a keyring', async () => {
    h.backend = 'basic_text'
    await expect(saveCredential('a', 'one')).rejects.toThrow('encryption not available')
    expect(await loadCredential('a')).toBeNull()
  })
})
