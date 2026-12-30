import { randomUUID } from 'crypto'
import { isDeepStrictEqual } from 'util'
import { z } from 'zod'
import { DEFAULT_LOCK_AFTER, LOCK_AFTER, mainField, MIN_PASSWORD, newSecret, SECRET_FIELDS, storedSecret, WARNING_KINDS, type ImportItem, type NewSecret, type SecretField, type SecretInfo, type SecretUse, type SecretWarning, type StoredSecret, type VaultState } from '../../shared/vault'
import { checkedValue, findWarnings } from './warnings'
import { forget, keyFromPassword, newKey, newPasswordWork, open, seal } from './crypto'
import type { FoundSecret } from './read-export'
import { parse, readVault, toText, useSecondCopy, VaultError, vaultExists, vaultPath, writeVault, type VaultFile } from './vault-file'

// ---------------------------------------------------------------------------
// The Password and secrets vault (ADR-023). One key encrypts everything in it,
// names too. That key is kept twice: locked with the person's password, and, if
// they want, by the system for this person. While the vault is open, only the key
// is in memory. Secrets are read from the file each time one is needed.
// ---------------------------------------------------------------------------

const KEY = 'shopfloor-vault/1/key'
const CONTENT = 'shopfloor-vault/1/content'

/** What the system keeps for the person who is signed in, such as in the macOS Keychain. */
export interface SystemKeeper {
  /** Why it can't be used here, or null. */
  problem: () => Promise<string | null>
  keep: (text: string) => Promise<string>
  /** May ask the person, such as for a fingerprint. */
  giveBack: (kept: string) => Promise<string>
}

/** What a person allowed: this secret, for this command of this step. Any change asks again. */
const permission = z.object({ secretId: z.string(), field: z.string(), project: z.string(), pipeline: z.string(), step: z.string(), command: z.string() })
export type SecretPermission = Omit<z.infer<typeof permission>, 'secretId' | 'field'>

const dismissal = z.object({ secretId: z.string(), kind: z.enum(WARNING_KINDS), others: z.array(z.string()) })

const content = z.object({ lockAfterMinutes: z.number(), secrets: z.array(storedSecret), allowed: z.array(permission), dismissed: z.array(dismissal).default([]) })
type Content = z.infer<typeof content>

const wrongPassword = (): VaultError => new VaultError('wrong-password', 'This is not the password of the vault.')

export class Vault {
  private key: Uint8Array | null = null
  private timer: NodeJS.Timeout | undefined
  private lockAfterMinutes = DEFAULT_LOCK_AFTER as number
  /** One change at a time, or the second would undo the first. */
  private last: Promise<unknown> = Promise.resolve()
  private waiting: Array<() => void> = []

  constructor(private readonly system: SystemKeeper, private readonly onChange: () => void = () => undefined, private readonly path = vaultPath()) {}

  get unlocked(): boolean {
    return this.key != null
  }

  async state(): Promise<VaultState> {
    const exists = vaultExists(this.path)
    let file: VaultFile | null = null
    let damage: VaultState['damage'] = null
    try {
      file = exists ? await readVault(this.path) : null
    } catch (err) {
      if (!(err instanceof VaultError)) throw err
      damage = { message: err.message, secondCopy: err.secondCopy }
    }
    return { damage, exists, unlocked: this.unlocked, systemUnlock: file?.system != null, systemProblem: await this.system.problem(), lockAfterMinutes: this.lockAfterMinutes }
  }

  async create(password: string): Promise<void> {
    checkPassword(password)
    await this.inTurn(async () => {
      if (vaultExists(this.path)) throw new VaultError('refused', 'There is a vault already.')
      const key = await newKey()
      await writeVault(this.path, {
        format: 'shopfloor-vault',
        version: 1,
        password: await lockWith(password, key),
        content: await sealContent({ lockAfterMinutes: DEFAULT_LOCK_AFTER, secrets: [], allowed: [], dismissed: [] }, key)
      })
      this.opened(key, DEFAULT_LOCK_AFTER)
    })
  }

  async unlock(password: string): Promise<void> {
    const file = await readVault(this.path)
    await this.openWith(file, await unlockWith(password, file))
  }

  async unlockWithSystem(): Promise<void> {
    const file = await readVault(this.path)
    if (file.system == null) throw new VaultError('refused', 'This vault only opens with its password.')
    let key: Uint8Array
    try {
      key = new Uint8Array(Buffer.from(await this.system.giveBack(file.system), 'base64'))
    } catch (err) {
      throw new VaultError('refused', `This computer did not give the key of the vault. Use the password instead. ${err instanceof Error ? err.message : ''}`.trim())
    }
    await this.openWith(file, key)
  }

  lock(): void {
    if (this.key == null) return
    clearTimeout(this.timer)
    forget(this.key)
    this.key = null
    this.onChange()
  }

  /** Calls back once, when it is next opened. Returns how to stop waiting. */
  onceUnlocked(act: () => void): () => void {
    this.waiting.push(act)
    return () => void (this.waiting = this.waiting.filter((waiting) => waiting !== act))
  }

  /** The person did something with the vault, so the time until it locks starts again. */
  touch(): void {
    clearTimeout(this.timer)
    if (this.key == null) return
    this.timer = setTimeout(() => this.lock(), this.lockAfterMinutes * 60_000)
    this.timer.unref()
  }

  async list(): Promise<SecretInfo[]> {
    const { secrets } = await this.read()
    return secrets.map(infoOf).sort((a, b) => a.name.localeCompare(b.name))
  }

  async warnings(): Promise<SecretWarning[]> {
    const { secrets, dismissed } = await this.read()
    return findWarnings(secrets, dismissed)
  }

  /** It stays away until the value changes. */
  async dismissWarning(id: string, kind: SecretWarning['kind'], dismissed: boolean): Promise<void> {
    const warning = (await this.warnings()).find((w) => w.secretId === id && w.kind === kind)
    await this.change((now) => {
      now.dismissed = now.dismissed.filter((given) => given.secretId !== id || given.kind !== kind)
      if (dismissed && warning != null) now.dismissed.push({ secretId: id, kind, others: warning.others })
    })
  }

  /** The value itself. Without a field, the one that is the secret. */
  async value(nameOrId: string, field?: string): Promise<string> {
    return find(await this.read(), nameOrId, field).value
  }

  /** The values that a step names, and which of them a person hasn't allowed it yet. */
  async forStep(uses: SecretUse[], by: SecretPermission): Promise<Array<SecretUse & { value: string; hidden: boolean; allowed: boolean }>> {
    const now = await this.read()
    return uses.map((use) => {
      const { secret, field, value } = find(now, use.name, use.field)
      return { ...use, value, hidden: field.hidden, allowed: now.allowed.some((given) => isDeepStrictEqual(given, { ...by, secretId: secret.id, field: field.id })) }
    })
  }

  allow(uses: SecretUse[], by: SecretPermission): Promise<void> {
    return this.change((now) => {
      for (const use of uses) {
        const { secret, field } = find(now, use.name, use.field)
        const given = { ...by, secretId: secret.id, field: field.id }
        // The one before was for a command that is no longer there
        now.allowed = now.allowed.filter((old) => !isDeepStrictEqual({ ...old, command: by.command }, given))
        now.allowed.push(given)
      }
    })
  }

  add(given: NewSecret): Promise<SecretInfo> {
    return this.change((now) => {
      const { name, kind, fields } = check(given)
      refuseTaken(now, name)
      const at = Date.now()
      const secret = { id: randomUUID(), name, kind, fields, createdAt: at, changedAt: at, secretChangedAt: at }
      now.secrets.push(secret)
      return infoOf(secret)
    })
  }

  /** What the person sees before anything is added. */
  async compare(found: FoundSecret[]): Promise<ImportItem[]> {
    const { secrets } = await this.read()
    const seen = new Map(secrets.map((secret) => [identity(secret), `${secret.name} in the vault`]))
    const names = secrets.map(({ name }) => name)
    return found.map((secret) => {
      const { username, website } = secret.fields
      const name = freeName(secret.name, names)
      names.push(name)
      const same = seen.get(identity(secret))
      if (same == null) seen.set(identity(secret), `${name} in this file`)
      return { name, kind: secret.kind, ...(username != null ? { username } : {}), ...(website != null ? { website } : {}), ...(same != null ? { same } : {}) }
    })
  }

  /** All or none. A name that is taken gets a number. */
  addAll(found: FoundSecret[]): Promise<void> {
    return this.change((now) => {
      const names = now.secrets.map(({ name }) => name)
      const at = Date.now()
      for (const { changedAt, ...given } of found) {
        const { name, kind, fields } = checkNamed({ ...given, name: freeName(given.name, names) })
        names.push(name)
        now.secrets.push({ id: randomUUID(), name, kind, fields, createdAt: at, changedAt: at, secretChangedAt: Math.min(changedAt ?? at, at) })
      }
    })
  }

  /** Everything, for an export. Asks for the password: an open vault on an unattended computer isn't enough to carry it away. */
  async everything(password: string): Promise<StoredSecret[]> {
    const file = await readVault(this.path)
    const key = await unlockWith(password, file)
    try {
      this.touch()
      return (await openContent(file, key)).secrets
    } finally {
      forget(key)
    }
  }

  /** Fields that are left out stay as they are, so a screen doesn't need the old values. */
  edit(id: string, { name, fields }: { name: string; fields: Record<string, string> }): Promise<SecretInfo> {
    return this.change((now) => {
      const secret = now.secrets.find((s) => s.id === id)
      if (secret == null) throw new VaultError('refused', 'This secret is not in the vault any more.')
      const next = check({ name, kind: secret.kind, fields: { ...secret.fields, ...fields } })
      refuseTaken(now, next.name, id)
      const main = mainField(secret.kind)
      if (checkedValue(next) !== checkedValue(secret)) now.dismissed = now.dismissed.filter((given) => given.secretId !== id)
      const at = Date.now()
      if (next.fields[main] !== secret.fields[main]) secret.secretChangedAt = at
      Object.assign(secret, { name: next.name, fields: next.fields, changedAt: at })
      return infoOf(secret)
    })
  }

  remove(id: string): Promise<void> {
    return this.change((now) => {
      now.secrets = now.secrets.filter((s) => s.id !== id)
      now.allowed = now.allowed.filter((given) => given.secretId !== id)
      now.dismissed = now.dismissed.filter((given) => given.secretId !== id)
    })
  }

  setLockAfter(minutes: number): Promise<void> {
    if (!(LOCK_AFTER as readonly number[]).includes(minutes)) return Promise.reject(new VaultError('refused', `Choose one of: ${LOCK_AFTER.join(', ')} minutes.`))
    return this.change((now) => {
      now.lockAfterMinutes = minutes
      this.lockAfterMinutes = minutes
    })
  }

  /** Asks for the old password too: an open vault on an unattended computer isn't enough to take it over. */
  async changePassword(old: string, password: string): Promise<void> {
    checkPassword(password)
    await this.inTurn(async () => {
      const file = await readVault(this.path)
      const key = await unlockWith(old, file)
      try {
        await writeVault(this.path, { ...file, password: await lockWith(password, key) })
      } finally {
        forget(key)
      }
      this.touch()
    })
  }

  async setSystemUnlock(on: boolean): Promise<void> {
    await this.inTurn(() =>
      this.withKey(async (key) => {
        const { system: _, ...file } = await readVault(this.path)
        if (!on) return writeVault(this.path, file)
        const problem = await this.system.problem()
        if (problem != null) throw new VaultError('refused', problem)
        await writeVault(this.path, { ...file, system: await this.system.keep(Buffer.from(key).toString('base64')) })
      })
    )
  }

  async useSecondCopy(): Promise<void> {
    this.lock()
    await this.inTurn(() => useSecondCopy(this.path))
  }

  private openKey(): Uint8Array {
    if (this.key == null) throw new VaultError('locked', 'The vault is locked.')
    this.touch()
    return this.key
  }

  private opened(key: Uint8Array, lockAfterMinutes: number): void {
    if (this.key !== key) forget(this.key)
    this.key = key
    this.lockAfterMinutes = lockAfterMinutes
    this.touch()
    for (const waiting of this.waiting.splice(0)) waiting()
    this.onChange()
  }

  private async openWith(file: VaultFile, key: Uint8Array): Promise<void> {
    const { lockAfterMinutes } = await openContent(file, key)
    this.opened(key, lockAfterMinutes)
  }

  /** With a copy of the key: the vault can lock while this works, which overwrites its own. */
  private async withKey<T>(act: (key: Uint8Array) => Promise<T>): Promise<T> {
    const key = Uint8Array.from(this.openKey())
    try {
      return await act(key)
    } finally {
      forget(key)
    }
  }

  private read(): Promise<Content> {
    return this.withKey(async (key) => openContent(await readVault(this.path), key))
  }

  /** Works on what is in the file now, and writes it only when all went well. */
  private change<T>(act: (now: Content) => T): Promise<T> {
    return this.inTurn(() =>
      this.withKey(async (key) => {
        const file = await readVault(this.path)
        const now = await openContent(file, key)
        const result = act(now)
        await writeVault(this.path, { ...file, content: await sealContent(now, key) })
        return result
      })
    )
  }

  private inTurn<T>(act: () => Promise<T>): Promise<T> {
    const turn = this.last.then(act)
    this.last = turn.catch(() => undefined)
    return turn
  }
}

/** An encrypted export is a small vault with a password of its own. */
export async function sealCopy(secrets: StoredSecret[], password: string): Promise<string> {
  checkPassword(password)
  const key = await newKey()
  try {
    return toText({ format: 'shopfloor-vault', version: 1, password: await lockWith(password, key), content: await sealContent({ lockAfterMinutes: DEFAULT_LOCK_AFTER, secrets, allowed: [], dismissed: [] }, key) })
  } finally {
    forget(key)
  }
}

export async function openCopy(text: string, password: string): Promise<FoundSecret[]> {
  const file = parse(text)
  const key = await unlockWith(password, file).catch((err: unknown) => {
    throw err instanceof VaultError && err.reason === 'wrong-password' ? new VaultError('wrong-password', 'This is not the password of the export.') : err
  })
  try {
    return (await openContent(file, key)).secrets.map(({ name, kind, fields, secretChangedAt }) => ({ name, kind, fields, changedAt: secretChangedAt }))
  } finally {
    forget(key)
  }
}

/** Two secrets with the same identity are one secret twice, whatever they are called. */
const identity = ({ kind, fields }: Pick<StoredSecret, 'kind' | 'fields'>): string =>
  JSON.stringify([kind, fields[mainField(kind)], fields['username'] ?? '', (fields['website'] ?? '').replace(/^https?:\/\/(www\.)?|\/+$/gi, '').toLowerCase()])

function freeName(name: string, taken: string[]): string {
  const free = (wanted: string): boolean => !taken.some((other) => same(other, wanted))
  if (free(name)) return name
  let n = 2
  while (!free(`${name.slice(0, 58)}-${n}`)) n++
  return `${name.slice(0, 58)}-${n}`
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

function find({ secrets }: Content, nameOrId: string, wanted?: string): { secret: StoredSecret; field: SecretField; value: string } {
  const secret = secrets.find((s) => s.id === nameOrId) ?? secrets.find((s) => same(s.name, nameOrId))
  if (secret == null) throw new VaultError('refused', `The vault has no secret "${nameOrId}".`)
  const field = SECRET_FIELDS[secret.kind].find(({ id }) => id === (wanted ?? mainField(secret.kind)))
  const value = field != null ? secret.fields[field.id] ?? '' : ''
  if (field == null || (wanted != null && value === '')) throw new VaultError('refused', `"${secret.name}" in the vault has no "${wanted}".`)
  return { secret, field, value }
}

function checkPassword(password: string): void {
  if (password.length < MIN_PASSWORD) throw new VaultError('refused', `Use at least ${MIN_PASSWORD} characters. A few words you can remember work well.`)
}

function check(given: NewSecret): NewSecret {
  const parsed = newSecret.safeParse(given)
  if (parsed.success) return parsed.data
  // Without the value: it could be a secret, and errors end up in logs
  throw new VaultError('refused', parsed.error.issues[0].message)
}

/** For many at once: says which one is wrong. */
function checkNamed(given: NewSecret): NewSecret {
  try {
    return check(given)
  } catch (err) {
    throw new VaultError('refused', `"${given.name}" can’t be added. ${(err as Error).message}`)
  }
}

function refuseTaken({ secrets }: Content, name: string, own?: string): void {
  if (secrets.some((s) => s.id !== own && same(s.name, name))) throw new VaultError('refused', `There is a secret named "${name}" already.`)
}

function infoOf({ fields, ...secret }: StoredSecret): SecretInfo {
  const filled = SECRET_FIELDS[secret.kind].filter(({ id }) => (fields[id] ?? '') !== '')
  return { ...secret, shown: Object.fromEntries(filled.filter((f) => !f.hidden).map(({ id }) => [id, fields[id]])), hidden: filled.filter((f) => f.hidden).map(({ id }) => id) }
}

async function lockWith(password: string, key: Uint8Array): Promise<VaultFile['password']> {
  const work = await newPasswordWork()
  const from = await keyFromPassword(password, work)
  try {
    return { work, key: await seal(key, from, KEY) }
  } finally {
    forget(from)
  }
}

async function unlockWith(password: string, { password: { work, key } }: VaultFile): Promise<Uint8Array> {
  const from = await keyFromPassword(password, work)
  try {
    const found = await open(key, from, KEY)
    if (found == null) throw wrongPassword()
    return found
  } finally {
    forget(from)
  }
}

async function sealContent(now: Content, key: Uint8Array): Promise<VaultFile['content']> {
  // Rounded up with spaces, so that the size says little about what is in it
  const text = JSON.stringify(content.parse(now))
  return seal(text.padEnd(Math.ceil((Buffer.byteLength(text) + 1) / 4096) * 4096 - (Buffer.byteLength(text) - text.length)), key, CONTENT)
}

async function openContent(file: VaultFile, key: Uint8Array): Promise<Content> {
  const bytes = await open(file.content, key, CONTENT)
  if (bytes == null) throw new VaultError('damaged', 'The vault’s key does not fit what is in it. Nothing was changed. If you have a backup of the vault, put it back.')
  try {
    return content.parse(JSON.parse(Buffer.from(bytes).toString('utf8')))
  } finally {
    forget(bytes)
  }
}
