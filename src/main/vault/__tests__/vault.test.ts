import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Vault, type SystemKeeper } from '../vault'

// Real encryption, with less work for the password: tests use many.
vi.mock('../crypto', async (load) => {
  const real = await load<typeof import('../crypto')>()
  return { ...real, newPasswordWork: async () => ({ ...(await real.newPasswordWork()), passes: 1, memoryBytes: 8 * 1024 * 1024 }) }
})

const PASSWORD = 'correct horse battery'
const VALUE = 'sk-live-very-secret'
let dir: string
let path: string
let kept: SystemKeeper
let vault: Vault
const changed = vi.fn()
const again = (): Vault => new Vault(kept, changed, path)
const files = (): string[] => readdirSync(dir).map((name) => join(dir, name))

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vault-'))
  path = join(dir, 'vault.json')
  changed.mockClear()
  // Stands in for the system: turns it around
  const turn = (text: string): string => [...text].reverse().join('')
  kept = { problem: async () => null, keep: async (text) => turn(text), giveBack: async (text) => turn(text) }
  vault = again()
})
afterEach(() => {
  vi.useRealTimers()
  vault.lock()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

const key = { name: 'deploy-key', kind: 'key' as const, fields: { value: VALUE } }

it('remembers which warnings were dismissed, until the value changes', async () => {
  await vault.create(PASSWORD)
  const { id } = await vault.add({ name: 'mail', kind: 'login', fields: { password: 'password1' } })
  await vault.dismissWarning(id, 'weak', true)
  const kinds = async (): Promise<Array<[string, boolean]>> => (await vault.warnings()).map((w) => [w.kind, w.dismissed])
  expect(await kinds()).toEqual([['weak', true]])
  await vault.edit(id, { name: 'mail', fields: { username: 'ada' } })
  expect(await kinds()).toEqual([['weak', true]])
  await vault.edit(id, { name: 'mail', fields: { password: 'password2' } })
  expect(await kinds()).toEqual([['weak', false]])
  await vault.dismissWarning(id, 'weak', true)
  await vault.dismissWarning(id, 'weak', false)
  expect(await kinds()).toEqual([['weak', false]])
})

describe('what is on the disk', () => {
  it('has no value and no name that anyone can read', async () => {
    await vault.create(PASSWORD)
    await vault.add(key)
    await vault.add({ name: 'shop-login', kind: 'login', fields: { username: 'marmot@example.com', password: 'hunter2hunter2', website: 'https://example.com' } })
    expect(files()).toHaveLength(2)
    for (const file of files()) {
      const text = readFileSync(file, 'utf8')
      for (const secret of [PASSWORD, VALUE, 'deploy-key', 'shop-login', 'marmot', 'hunter2', 'example.com']) {
        expect(text).not.toContain(secret)
        expect(text).not.toContain(Buffer.from(secret).toString('base64').slice(0, -4))
      }
      if (process.platform !== 'win32') expect(statSync(file).mode & 0o077).toBe(0)
    }
    expect(await again().state()).toMatchObject({ exists: true, unlocked: false })
  })

  it('doesn’t give away how much is in it', async () => {
    await vault.create(PASSWORD)
    const { size } = statSync(path)
    await vault.add({ name: 'é', kind: 'note', fields: { text: 'x' } }).catch(() => undefined)
    await vault.add({ name: 'n', kind: 'note', fields: { text: 'éééé' } })
    expect(statSync(path).size).toBe(size)
  })
})

describe('opening it', () => {
  it('takes the password, also when its letters are typed in another way', async () => {
    await vault.create('caf\u00e9 au lait complet')
    await vault.add(key)
    vault.lock()
    await expect(vault.value('deploy-key')).rejects.toMatchObject({ reason: 'locked' })
    await expect(vault.unlock('cafe au lait complet')).rejects.toMatchObject({ reason: 'wrong-password' })
    expect(vault.unlocked).toBe(false)
    await vault.unlock('cafe\u0301 au lait complet')
    expect(await vault.value('Deploy-Key')).toBe(VALUE)
  })

  it('works with what the system keeps, once the person wants that', async () => {
    await vault.create(PASSWORD)
    await vault.add(key)
    await expect(again().unlockWithSystem()).rejects.toThrow('only opens with its password')
    await vault.setSystemUnlock(true)
    const other = again()
    await other.unlockWithSystem()
    expect(await other.value('deploy-key')).toBe(VALUE)
    kept.giveBack = async () => Promise.reject(new Error('Cancelled'))
    await expect(again().unlockWithSystem()).rejects.toThrow('Use the password instead')
    await vault.setSystemUnlock(false)
    expect((await vault.state()).systemUnlock).toBe(false)
    kept.problem = async () => 'No keyring here.'
    await expect(vault.setSystemUnlock(true)).rejects.toThrow('No keyring here.')
  })

  it('locks after the set time without use', async () => {
    await vault.create(PASSWORD)
    await vault.setLockAfter(5)
    vi.useFakeTimers()
    changed.mockClear()
    vault.touch()
    vi.advanceTimersByTime(4 * 60_000)
    vault.touch()
    vi.advanceTimersByTime(4 * 60_000)
    expect(vault.unlocked).toBe(true)
    vi.advanceTimersByTime(60_000)
    expect(vault.unlocked).toBe(false)
    expect(changed).toHaveBeenCalledOnce()
    vi.useRealTimers()
    const other = again()
    await other.unlock(PASSWORD)
    expect((await other.state()).lockAfterMinutes).toBe(5)
  })

  it('leaves the vault whole when it locks in the middle of a change', async () => {
    await vault.create(PASSWORD)
    const adding = vault.add(key)
    for (let i = 0; i < 5; i++) await Promise.resolve()
    vault.lock()
    await adding.catch(() => undefined)
    await vault.unlock(PASSWORD)
    expect(Array.isArray(await vault.list())).toBe(true)
  })

  it('changes the password only with the old one, and the old one no longer opens any copy', async () => {
    await vault.create(PASSWORD)
    await expect(vault.changePassword('wrong wrong wrong', 'a new long password')).rejects.toMatchObject({ reason: 'wrong-password' })
    await expect(vault.changePassword(PASSWORD, 'short')).rejects.toThrow('at least 12')
    await vault.changePassword(PASSWORD, 'a new long password')
    writeFileSync(path, 'broken')
    await vault.useSecondCopy()
    await expect(vault.unlock(PASSWORD)).rejects.toMatchObject({ reason: 'wrong-password' })
    await vault.unlock('a new long password')
  })
})

describe('a damaged file', () => {
  it.each([
    ['cut off', (text: string) => text.slice(0, text.length / 2)],
    ['empty', () => ''],
    ['changed', (text: string) => text.replace(/"box": "(.)/, (_, c: string) => `"box": "${c === 'A' ? 'B' : 'A'}`)]
  ])('that is %s is told from a wrong password, and the second copy brings all back', async (_name, damage) => {
    await vault.create(PASSWORD)
    await vault.add(key)
    const broken = damage(readFileSync(path, 'utf8'))
    writeFileSync(path, broken)
    vault.lock()
    await expect(vault.unlock(PASSWORD)).rejects.toMatchObject({ reason: 'damaged', message: expect.stringContaining('second copy is good') })
    expect(readFileSync(path, 'utf8')).toBe(broken)
    await vault.useSecondCopy()
    await vault.unlock(PASSWORD)
    expect(await vault.value('deploy-key')).toBe(VALUE)
    expect(files().some((file) => file.includes('.damaged-') && readFileSync(file, 'utf8') === broken)).toBe(true)
  })

  it('says what to do when both copies are gone bad, and never makes a new vault over them', async () => {
    await vault.create(PASSWORD)
    for (const file of files()) writeFileSync(file, '{}')
    await expect(vault.unlock(PASSWORD)).rejects.toThrow('put it back')
    await expect(vault.create(PASSWORD)).rejects.toThrow('a vault already')
    expect(files().map((file) => readFileSync(file, 'utf8'))).toEqual(['{}', '{}'])
  })

  it('from a newer Shopfloor is left alone', async () => {
    writeFileSync(path, JSON.stringify({ format: 'shopfloor-vault', version: 2 }))
    await expect(vault.unlock(PASSWORD)).rejects.toMatchObject({ reason: 'newer' })
  })
})

describe('the secrets', () => {
  beforeEach(() => vault.create(PASSWORD))

  it('are listed without their values', async () => {
    await vault.add({ name: 'shop', kind: 'login', fields: { username: 'marmot', password: VALUE } })
    const list = await vault.list()
    expect(list).toMatchObject([{ name: 'shop', shown: { username: 'marmot' }, hidden: ['password'] }])
    expect(JSON.stringify(list)).not.toContain(VALUE)
  })

  it('are changed field by field, all at once, and removed', async () => {
    const [a] = await Promise.all([vault.add(key), vault.add({ ...key, name: 'second' })])
    expect(await vault.list()).toHaveLength(2)
    const edited = await vault.edit(a.id, { name: 'renamed', fields: {} })
    expect(edited.secretChangedAt).toBe(a.secretChangedAt)
    expect(await vault.value('renamed')).toBe(VALUE)
    await vault.remove(a.id)
    expect((await vault.list()).map((s) => s.name)).toEqual(['second'])
  })

  it('are refused when they can’t be used, without repeating the value', async () => {
    await vault.add(key)
    await expect(vault.add({ ...key, name: 'DEPLOY-KEY' })).rejects.toThrow('already')
    for (const wrong of [{ ...key, name: 'has space' }, { ...key, name: '../x' }, { ...key, name: 'empty', fields: { value: '' } }, { ...key, name: 'x', fields: { value: VALUE, other: VALUE } }]) {
      const err = (await vault.add(wrong).catch((e: unknown) => e)) as Error
      expect(err.message).not.toContain(VALUE)
      expect(err).toMatchObject({ reason: 'refused' })
    }
    await expect(vault.value('deploy-key', 'password')).rejects.toThrow('has no "password"')
  })
})
