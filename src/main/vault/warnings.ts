import type { ZxcvbnFactory } from '@zxcvbn-ts/core'
import { OLD_AFTER_DAYS, SECRET_FIELDS, type SecretWarning, type StoredSecret } from '../../shared/vault'

// What to warn about, found out on this computer alone: neither this nor
// zxcvbn-ts sends anything. Its list of common passwords comes with the app.

/** The values that someone could guess or try elsewhere. A note or a private key isn't one. */
const CHECKED: Partial<Record<StoredSecret['kind'], string>> = { login: 'password', key: 'value', certificate: 'passphrase' }

export const checkedValue = ({ kind, fields }: Pick<StoredSecret, 'kind' | 'fields'>): string => fields[CHECKED[kind] ?? ''] ?? ''

/** zxcvbn's own scale ends at 4. From 3 on, a stolen and well kept password holds for years. */
const STRONG = 3

let guesser: Promise<ZxcvbnFactory> | undefined
/** Its word lists take a moment and 10 MB, so only once somebody needs them. */
const loadGuesser = (): Promise<ZxcvbnFactory> =>
  (guesser ??= (async () => {
    const [{ ZxcvbnFactory: Factory }, common, english] = await Promise.all([import('@zxcvbn-ts/core'), import('@zxcvbn-ts/language-common'), import('@zxcvbn-ts/language-en')])
    return new Factory({ translations: english.translations, graphs: common.adjacencyGraphs, dictionary: { ...common.dictionary, ...english.dictionary } })
  })())

/** Dismissed ones are left in, so that the person can bring them back. */
export async function findWarnings(secrets: StoredSecret[], dismissed: Dismissed[], now = Date.now()): Promise<SecretWarning[]> {
  const withValue = secrets.filter((secret) => checkedValue(secret) !== '')
  if (withValue.length === 0) return []
  const strength = await loadGuesser()
  return withValue.flatMap((secret) => {
    const found: Array<Pick<SecretWarning, 'kind' | 'reason'> & { others?: string[] }> = []
    // What is in the other fields is the first thing that someone would try
    const known = SECRET_FIELDS[secret.kind].filter(({ hidden }) => !hidden).flatMap(({ id }) => (secret.fields[id] ?? '').split(/[^\p{L}\p{N}]+/u)).concat(secret.name.split(/[._-]/), secret.name)
    const { score, crackTimes, feedback } = strength.check(checkedValue(secret), known.filter((word) => word.length > 2))
    if (score < STRONG) {
      const time = crackTimes.offlineSlowHashingXPerSecond.display
      found.push({ kind: 'weak', reason: `Can be guessed in ${time}.${feedback.warning != null ? ` ${feedback.warning}` : ''}` })
    }
    const others = withValue.filter((other) => other.id !== secret.id && checkedValue(other) === checkedValue(secret))
    if (others.length > 0) {
      const named = others.map(({ name }) => name).sort()
      found.push({ kind: 'reused', reason: `The same as ${named.slice(0, 3).join(', ')}${named.length > 3 ? ` and ${named.length - 3} more` : ''}.`, others: others.map(({ id }) => id) })
    }
    const days = Math.floor((now - secret.secretChangedAt) / 86_400_000)
    // The passphrase of a certificate has no date of its own
    if (secret.kind !== 'certificate' && days > OLD_AFTER_DAYS) found.push({ kind: 'old', reason: `Not changed for ${inWords(days)}.` })
    return found.map(({ kind, reason, others: now = [] }) => ({
      secretId: secret.id,
      kind,
      reason,
      // One more secret with the same password is news
      dismissed: dismissed.some((given) => given.secretId === secret.id && given.kind === kind && now.every((id) => given.others.includes(id))),
      others: now
    }))
  })
}

export interface Dismissed {
  secretId: string
  kind: SecretWarning['kind']
  /** The secrets that had the same value then. */
  others: string[]
}

const inWords = (days: number): string => {
  const years = Math.floor(days / 365)
  return years === 1 ? 'over a year' : `over ${years} years`
}
