import { z } from 'zod'

// What the Password and secrets vault keeps, and what may be shown of it. How it
// is kept is in src/main/vault and ADR-023.

export const SECRET_KINDS = ['login', 'key', 'certificate', 'note'] as const
export type SecretKind = (typeof SECRET_KINDS)[number]

export interface SecretField {
  id: string
  label: string
  /** Never shown or sent without being asked for. The others help to find a secret. */
  hidden: boolean
  /** Can have line breaks. */
  long?: boolean
}

/** Hidden too: people keep recovery codes in there. */
const NOTES: SecretField = { id: 'notes', label: 'Notes', hidden: true, long: true }

/** The first hidden field is the secret itself: what a step gets when it names no field. */
export const SECRET_FIELDS: Readonly<Record<SecretKind, readonly SecretField[]>> = {
  login: [
    { id: 'username', label: 'User name', hidden: false },
    { id: 'password', label: 'Password', hidden: true },
    { id: 'website', label: 'Website', hidden: false },
    NOTES
  ],
  key: [{ id: 'value', label: 'Key', hidden: true, long: true }, NOTES],
  certificate: [
    { id: 'certificate', label: 'Certificate', hidden: false, long: true },
    { id: 'private-key', label: 'Private key', hidden: true, long: true },
    { id: 'passphrase', label: 'Passphrase of the key', hidden: true },
    NOTES
  ],
  note: [{ id: 'text', label: 'Note', hidden: true, long: true }]
}

export const mainField = (kind: SecretKind): string => SECRET_FIELDS[kind].find((field) => field.hidden)?.id ?? SECRET_FIELDS[kind][0].id

/** A step names a secret by this, so it has no spaces and nothing that a shell or YAML reads. */
export const secretName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, 'Use up to 64 letters, digits, dots, dashes and underscores, and start with a letter or digit.')

const TOO_LONG = 100_000
export const newSecret = z
  .strictObject({
    name: secretName,
    kind: z.enum(SECRET_KINDS),
    fields: z.record(z.string(), z.string().max(TOO_LONG, 'This is too long for the vault.'))
  })
  .superRefine(({ kind, fields }, context) => {
    const known = SECRET_FIELDS[kind].map(({ id }) => id)
    const unknown = Object.keys(fields).find((id) => !known.includes(id))
    if (unknown != null) context.addIssue({ code: 'custom', path: ['fields', unknown], message: `A ${kind} has no "${unknown}".` })
    if ((fields[mainField(kind)] ?? '') === '') context.addIssue({ code: 'custom', path: ['fields', mainField(kind)], message: 'Fill in the secret itself.' })
  })
export type NewSecret = z.infer<typeof newSecret>

const time = z.number().int().nonnegative()
/** As it is in the vault. */
export const storedSecret = z.object({ id: z.string(), name: secretName, kind: z.enum(SECRET_KINDS), fields: z.record(z.string(), z.string()), createdAt: time, changedAt: time, secretChangedAt: time })
export type StoredSecret = z.infer<typeof storedSecret>

/** What a screen may have without asking for a value. */
export interface SecretInfo extends Omit<StoredSecret, 'fields'> {
  /** Only the fields that aren't hidden. */
  shown: Record<string, string>
  /** The hidden fields that are filled in. */
  hidden: string[]
}

export interface VaultState {
  exists: boolean
  unlocked: boolean
  /** Whether it can be opened without the password, with what the system keeps for this person. */
  systemUnlock: boolean
  /** Why the system can't keep a key here, or null when it can. */
  systemProblem: string | null
  lockAfterMinutes: number
  /** Why its file can't be read, or null when it can. */
  damage: { message: string; secondCopy: boolean } | null
}

export const WARNING_KINDS = ['weak', 'reused', 'old'] as const
export interface SecretWarning {
  secretId: string
  kind: (typeof WARNING_KINDS)[number]
  /** Never has the value in it. */
  reason: string
  dismissed: boolean
  /** The other secrets it is about. */
  others: string[]
}
export const OLD_AFTER_DAYS = 365

/** One secret of an export, without what is hidden in it. */
export interface ImportItem {
  name: string
  kind: SecretKind
  username?: string
  website?: string
  /** What it is the same as, in the vault or earlier in the file. */
  same?: string
}

export interface ImportPreview {
  /** The name of the file. */
  file: string
  /** The password manager that wrote it. */
  from: string
  items: ImportItem[]
  /** How many entries had nothing in them. */
  empty: number
}

/** `encrypted` is Shopfloor's own. The others are for other password managers, and anyone can read them. */
export const EXPORT_FORMATS = ['encrypted', 'json', 'csv'] as const
export type ExportFormat = (typeof EXPORT_FORMATS)[number]

/** A step that names a secret, in any project of this person. */
export interface SecretUser {
  projectId: string
  project: string
  pipeline: string
  step: string
  ref: string
}

/** What the screens can ask of the vault. A value only leaves it through `value` and `copy`. */
export interface VaultApi {
  state: () => Promise<VaultState>
  create: (password: string, systemUnlock: boolean) => Promise<void>
  unlock: (password: string) => Promise<void>
  unlockWithSystem: () => Promise<void>
  lock: () => Promise<void>
  list: () => Promise<SecretInfo[]>
  users: () => Promise<SecretUser[]>
  /** Weak, reused and old passwords, also the dismissed ones. */
  warnings: () => Promise<SecretWarning[]>
  dismissWarning: (id: string, kind: SecretWarning['kind'], dismissed: boolean) => Promise<void>
  value: (id: string, field: string) => Promise<string>
  /** Puts it on the clipboard, and takes it off after a while. Returns after how many seconds. */
  copy: (id: string, field: string) => Promise<number>
  add: (secret: NewSecret) => Promise<SecretInfo>
  edit: (id: string, change: { name: string; fields: Record<string, string> }) => Promise<SecretInfo>
  remove: (id: string) => Promise<void>
  /** Asks for a file. Null when the person cancels, and 'password' when it is an encrypted export: `openImport` goes on. */
  readImport: () => Promise<ImportPreview | 'password' | null>
  openImport: (password: string) => Promise<ImportPreview>
  /** By their place in the preview. Returns how many were added. */
  addImported: (places: number[]) => Promise<number>
  /** Deletes the file that was imported. */
  deleteImported: () => Promise<void>
  forgetImport: () => Promise<void>
  /** Asks where to save it, and returns that, or null when the person cancels. */
  exportTo: (format: ExportFormat, password: string, newPassword?: string) => Promise<string | null>
  setLockAfter: (minutes: number) => Promise<void>
  changePassword: (old: string, password: string) => Promise<void>
  setSystemUnlock: (on: boolean) => Promise<void>
  useSecondCopy: () => Promise<void>
}

export const MIN_PASSWORD = 12
export const LOCK_AFTER = [5, 15, 30, 60, 240] as const
export const DEFAULT_LOCK_AFTER = 15

// ---------------------------------------------------------------------------
// Secrets of a pipeline step: `secrets: { DEPLOY_KEY: server-key }`. Its command
// gets each one in the variable on the left. On the right is the name of a
// secret, or `name/field` for one part of it, such as `database/username`.
// ---------------------------------------------------------------------------

export interface SecretUse {
  /** As the step names it. */
  ref: string
  name: string
  field?: string
}

/** Shorter values can't be kept out of a log: they are in many other words. */
export const SHORTEST_VALUE = 4

const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/
const COMMANDS = ['run-shell', 'run-tests', 'custom']

export function readSecretRef(ref: string): SecretUse | null {
  const [name, field, ...more] = ref.split('/')
  if (more.length > 0 || !secretName.safeParse(name).success || (field != null && !/^[a-z-]+$/.test(field))) return null
  return { ref, name, ...(field != null ? { field } : {}) }
}

/** By the variable that gets it. */
export function secretsOf(step: { [key: string]: unknown } | object): Record<string, string> {
  const secrets = (step as { secrets?: unknown }).secrets
  return secrets != null && typeof secrets === 'object' && !Array.isArray(secrets) ? (secrets as Record<string, string>) : {}
}

/** What is wrong with the secrets that a step names, in words for the person. */
export function secretProblems(step: { type: string }): string[] {
  const secrets = Object.entries(secretsOf(step))
  if (secrets.length === 0) return []
  if (step.type === 'invoke-model') return ['An agent never gets a secret. Give it to a step that runs a command']
  if (!COMMANDS.includes(step.type)) return ['Only a step that runs a command can get a secret']
  return secrets.flatMap(([variable, ref]) => {
    if (!VARIABLE.test(variable)) return [`"${variable}" can't be the name of a variable. Use letters, digits and underscores`]
    if (variable.toUpperCase() === 'PATH' || variable.toUpperCase().startsWith('SHOPFLOOR_')) return [`${variable} is taken. Choose another variable for the secret`]
    return typeof ref !== 'string' || readSecretRef(ref) == null ? [`${variable} needs the name of a secret`] : []
  })
}

/** Names the variable with what the app found out for `check-refs`, as JSON. */
export const SECRET_FINDINGS_ENV = 'SHOPFLOOR_SECRET_FINDINGS'

export interface RefFinding {
  ref: string
  /** Null when it is in the vault. */
  problem: string | null
  inLog: boolean
}

export const isUsedBy = ({ name }: { name: string }, { ref }: Pick<SecretUser, 'ref'>): boolean => ref.split('/')[0].toLowerCase() === name.toLowerCase()
