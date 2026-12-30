import { z } from 'zod'

// What the Password and secrets vault keeps, and what may be shown of it. How it
// is kept is in src/main/vault and ADR-023.

export const SECRET_KINDS = ['login', 'key', 'certificate', 'note'] as const
export type SecretKind = (typeof SECRET_KINDS)[number]

interface SecretField {
  id: string
  label: string
  /** Never shown or sent without being asked for. The others help to find a secret. */
  hidden: boolean
  /** Can have line breaks. */
  long?: boolean
}

/** The first hidden field is the secret itself: what a step gets when it names no field. */
export const SECRET_FIELDS: Readonly<Record<SecretKind, readonly SecretField[]>> = {
  login: [
    { id: 'username', label: 'User name', hidden: false },
    { id: 'password', label: 'Password', hidden: true },
    { id: 'website', label: 'Website', hidden: false }
  ],
  key: [{ id: 'value', label: 'Key', hidden: true, long: true }],
  certificate: [
    { id: 'certificate', label: 'Certificate', hidden: false, long: true },
    { id: 'private-key', label: 'Private key', hidden: true, long: true },
    { id: 'passphrase', label: 'Passphrase of the key', hidden: true }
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
}

export const MIN_PASSWORD = 12
export const LOCK_AFTER = [5, 15, 30, 60, 240] as const
export const DEFAULT_LOCK_AFTER = 15
