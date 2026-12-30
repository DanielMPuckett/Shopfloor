import { parse as parseCsv } from 'csv-parse/sync'
import { strFromU8, unzipSync } from 'fflate'
import { SaxesParser } from 'saxes'
import { z } from 'zod'
import type { NewSecret } from '../../shared/vault'
import { VaultError } from './vault-file'

// Reads what other password managers write when they export. Everything ends up
// as an Entry first, so that each format only says where its parts are.

export interface Entry {
  title: string
  username?: string
  password?: string
  website?: string
  notes?: string
  /** What has no field of its own here, such as one-time codes. Goes into the notes. */
  more?: Array<[label: string, value: string]>
  /** A key instead of a login. */
  key?: string
  changedAt?: number
}

export interface FoundSecret extends NewSecret {
  changedAt?: number
}

export interface ReadExport {
  from: string
  secrets: FoundSecret[]
  /** How many entries had nothing in them. */
  empty: number
}

const refuse = (message: string): VaultError => new VaultError('refused', message)
const LARGEST = 50 * 1024 * 1024
const ONE_TIME = 'One-time code'

export function readExport(bytes: Uint8Array): ReadExport {
  if (bytes.length > LARGEST) throw refuse('This file is too large to be an export of passwords.')
  const { from, entries } = readEntries(bytes)
  const secrets = entries.flatMap((entry) => toSecret(entry) ?? [])
  if (secrets.length === 0) throw refuse('There is no password in this file.')
  return { from, secrets, empty: entries.length - secrets.length }
}

function readEntries(bytes: Uint8Array): { from: string; entries: Entry[] } {
  const starts = (...first: number[]): boolean => first.every((byte, i) => bytes[i] === byte)
  if (starts(0x03, 0xd9, 0xa2, 0x9a)) throw refuse('This is a KeePass database, not an export. In KeePass, choose File, Export, and KeePass XML. In KeePassXC, choose Database, Export, and XML.')
  if (starts(0x50, 0x4b)) return readZip(bytes)
  const text = new TextDecoder(starts(0xff, 0xfe) ? 'utf-16le' : 'utf-8').decode(bytes)
  const first = text.trimStart()[0]
  if (first === '{') return { from: 'Bitwarden', entries: readBitwarden(text) }
  if (first === '<') return { from: 'KeePass', entries: readKeePassXml(text) }
  return readCsv(text)
}

function readZip(bytes: Uint8Array): { from: string; entries: Entry[] } {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (name !== 'export.data' && name !== 'data.json') return false
        if (originalSize > LARGEST) throw refuse('This file is too large to be an export of passwords.')
        return true
      }
    })
  } catch (err) {
    throw err instanceof VaultError ? err : refuse('This file is damaged.')
  }
  if (files['export.data'] != null) return { from: '1Password', entries: read1Password(strFromU8(files['export.data'])) }
  if (files['data.json'] != null) return { from: 'Bitwarden', entries: readBitwarden(strFromU8(files['data.json'])) }
  throw refuse('This is not an export that Shopfloor knows.')
}

const text = z.string().nullish().transform((value) => value ?? undefined)
const date = z.unknown().transform((value) => {
  const at = typeof value === 'number' ? value * 1000 : Date.parse(String(value))
  return Number.isFinite(at) && at > 0 ? at : undefined
})

function readJson<T extends z.ZodType>(shape: T, json: string, from: string): z.output<T> {
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    throw refuse('This file is damaged.')
  }
  const parsed = shape.safeParse(value)
  // Without what was in it: that could be a password
  if (!parsed.success) throw refuse(`This is not an export of ${from} that Shopfloor knows.`)
  return parsed.data
}

const filled = (lines: Array<[string, string | undefined]>): Array<[string, string]> => lines.filter((line): line is [string, string] => (line[1] ?? '') !== '')

const parts = z.record(z.string(), z.unknown()).nullish().transform((value) => filled(Object.entries(value ?? {}).map(([label, v]) => [inWords(label), typeof v === 'string' ? v : undefined])))
const bitwarden = z.object({
  items: z.array(
    z.object({
      name: text,
      notes: text,
      fields: z.array(z.object({ name: text, value: text })).nullish(),
      login: z.object({ username: text, password: text, totp: text, uris: z.array(z.object({ uri: text })).nullish(), passwordRevisionDate: date.optional() }).nullish(),
      card: parts,
      identity: parts,
      sshKey: z.object({ privateKey: text, publicKey: text }).nullish(),
      revisionDate: date.optional(),
      deletedDate: z.unknown().optional()
    })
  )
})

/** "cardholderName" is "Cardholder name" to a person. */
const inWords = (id: string): string => id.replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`).replace(/^./, (first) => first.toUpperCase())

function readBitwarden(json: string): Entry[] {
  if (/"encrypted"\s*:\s*true/.test(json.slice(0, 500))) throw refuse('This export is encrypted, and only Bitwarden can read it. Export again and choose .json without a password. Delete that file afterwards.')
  return readJson(bitwarden, json, 'Bitwarden')
    .items.filter(({ deletedDate }) => deletedDate == null)
    .map(({ name, notes, fields, login, card, identity, sshKey, revisionDate }) => {
      const [website, ...others] = (login?.uris ?? []).map(({ uri }) => uri)
      return {
        title: name ?? '',
        username: login?.username,
        password: login?.password,
        website,
        notes,
        key: sshKey?.privateKey,
        more: filled([
          ...others.map((uri): [string, string | undefined] => ['Website', uri]),
          [ONE_TIME, login?.totp],
          ['Public key', sshKey?.publicKey],
          ...card,
          ...identity,
          ...(fields ?? []).map((field): [string, string | undefined] => [field.name ?? 'Field', field.value])
        ]),
        changedAt: login?.passwordRevisionDate ?? revisionDate
      }
    })
}

const onePassword = z.object({
  accounts: z.array(
    z.object({
      vaults: z.array(
        z.object({
          items: z.array(
            z.object({
              updatedAt: date.optional(),
              state: text,
              categoryUuid: text,
              overview: z.object({ title: text, url: text, urls: z.array(z.object({ url: text })).nullish() }),
              details: z.object({
                loginFields: z.array(z.object({ value: z.unknown().optional(), name: text, designation: text })).nullish(),
                notesPlain: text,
                password: text,
                sections: z.array(z.object({ fields: z.array(z.object({ title: text, id: text, value: z.record(z.string(), z.unknown()).nullish() })).nullish() })).nullish()
              })
            })
          )
        })
      )
    })
  )
})

const API_KEY = '112'

function read1Password(json: string): Entry[] {
  const { accounts } = readJson(onePassword, json, '1Password')
  return accounts
    .flatMap(({ vaults }) => vaults.flatMap(({ items }) => items))
    .filter(({ state }) => state !== 'trashed')
    .map(({ overview, details, categoryUuid, updatedAt }) => {
      const main = (designation: string): string | undefined => {
        const value = details.loginFields?.find((field) => field.designation === designation)?.value
        return typeof value === 'string' ? value : undefined
      }
      const fields = (details.sections ?? []).flatMap((section) => section.fields ?? [])
      const take = (id: string): string | undefined => {
        const at = fields.findIndex((field) => field.id === id)
        return at < 0 ? undefined : wordsOf(fields.splice(at, 1)[0].value)
      }
      const ssh = fields.map(({ value }) => value?.['sshKey']).find((value): value is { privateKey?: string; metadata?: { publicKey?: string } } => value != null && typeof value === 'object')
      const isKey = categoryUuid === API_KEY
      const urls = [...new Set([overview.url, ...(overview.urls ?? []).map(({ url }) => url)])].filter((url) => url != null && url !== '')
      return {
        title: overview.title ?? '',
        username: main('username'),
        password: main('password') ?? details.password,
        website: urls[0],
        notes: details.notesPlain,
        key: ssh?.privateKey ?? (isKey ? take('credential') : undefined),
        more: filled([
          ...urls.slice(1).map((url): [string, string | undefined] => ['Website', url]),
          ['Public key', ssh?.metadata?.publicKey],
          ...fields.filter(({ value }) => value?.['sshKey'] == null).map(({ title, id, value }): [string, string | undefined] => ['totp' in (value ?? {}) ? ONE_TIME : title != null && title !== '' ? title : inWords(id ?? 'Field'), wordsOf(value)])
        ]),
        changedAt: updatedAt
      }
    })
}

/** 1Password writes a field as { concealed: "…" }, { date: 1700000000 } or { address: { … } }. */
function wordsOf(value: Record<string, unknown> | null | undefined): string | undefined {
  const [kind, inner] = Object.entries(value ?? {})[0] ?? []
  if (inner == null || inner === '') return undefined
  if (kind === 'date' && typeof inner === 'number') return new Date(inner * 1000).toISOString().slice(0, 10)
  if (kind === 'email' && typeof inner === 'object') return wordsOf({ text: (inner as { email_address?: unknown }).email_address })
  if (typeof inner === 'object') return Object.values(inner).filter((part) => typeof part === 'string' && part !== '').join(', ') || undefined
  return String(inner)
}

function readKeePassXml(xml: string): Entry[] {
  const parser = new SaxesParser()
  const path: string[] = []
  const entries: Array<Entry & { group: string }> = []
  /** The groups around it, by their id. */
  const groups: string[] = []
  let known = false
  let bin = ''
  let entry: Record<string, string> | null = null
  let [name, value] = ['', '']
  let content = ''
  parser.on('opentag', ({ name: tag }) => {
    path.push(tag)
    content = ''
    if (path.length === 1) known = tag === 'KeePassFile'
    if (tag === 'Group') groups.push('')
    // The older versions of an entry are in there too
    if (tag === 'Entry' && !path.includes('History')) entry = {}
  })
  parser.on('text', (part) => void (content += part))
  parser.on('cdata', (part) => void (content += part))
  parser.on('closetag', ({ name: tag }) => {
    path.pop()
    const inside = path.at(-1)
    if (tag === 'RecycleBinUUID') bin = content
    if (tag === 'UUID' && inside === 'Group') groups[groups.length - 1] = content
    if (tag === 'Group') groups.pop()
    if (entry == null || path.includes('History')) return
    if (tag === 'Key') name = content
    if (tag === 'Value') value = content
    if (tag === 'String') entry[name] = value
    if (tag === 'String') [name, value] = ['', '']
    if (tag === 'LastModificationTime') entry[' changed'] = content
    if (tag !== 'Entry') return
    const { Title = '', UserName, Password, URL: website, Notes, ' changed': changed = '', ...others } = entry
    const more = Object.entries(others).map(([label, v]): [string, string] => [/^(otp|TOTP Seed|TimeOtp-Secret.*)$/i.test(label) ? ONE_TIME : label, v])
    entries.push({ title: Title, username: UserName, password: Password, website, notes: Notes, more: filled(more), changedAt: date.parse(changed), group: groups.join(' ') })
    entry = null
  })
  try {
    parser.write(xml.replace(/^\uFEFF/, '')).close()
  } catch {
    throw refuse('This file is damaged.')
  }
  if (!known) throw refuse('This is not an export that Shopfloor knows.')
  // KeePass writes a row of zeros when there is no bin
  return entries.filter(({ group }) => bin === '' || /^A+=*$/.test(bin) || !group.split(' ').includes(bin))
}

/** What the columns of 1Password, Bitwarden, KeePass, KeePassXC and the browsers are called. */
const COLUMNS: Record<string, keyof Entry | 'code' | 'fields'> = {
  title: 'title', name: 'title', account: 'title',
  username: 'username', login_username: 'username', 'login name': 'username',
  password: 'password', login_password: 'password',
  url: 'website', login_uri: 'website', 'web site': 'website', website: 'website',
  notes: 'notes', note: 'notes', comments: 'notes',
  otpauth: 'code', totp: 'code', login_totp: 'code', fields: 'fields',
  'last modified': 'changedAt'
}
/** How they order entries, which the vault doesn't do. */
const LEFT_OUT = new Set(['folder', 'favorite', 'type', 'reprompt', 'group', 'icon', 'archived', 'tags', 'created', 'collections'])

function readCsv(csv: string): { from: string; entries: Entry[] } {
  const read = (escape: string): string[][] => {
    try {
      return parseCsv(csv, { bom: true, escape, relax_column_count: true, skip_empty_lines: true })
    } catch {
      throw refuse('This is not an export that Shopfloor knows, or it is damaged.')
    }
  }
  const first = csv.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0].toLowerCase()
  // KeePass writes \" where the others write ""
  const [head = [], ...rows] = read(first.includes('login name') ? '\\' : '"')
  const columns = head.map((label) => ({ label, id: label.trim().toLowerCase() }))
  const has = (...ids: string[]): boolean => ids.every((id) => columns.some((column) => column.id === id))
  if (!columns.some(({ id }) => COLUMNS[id] === 'password') || !columns.some(({ id }) => COLUMNS[id] === 'title' || COLUMNS[id] === 'website')) {
    throw refuse('This is not an export that Shopfloor knows. Its first line has to name the columns, with one for the password.')
  }
  const from = has('login_password') ? 'Bitwarden' : has('otpauth') ? '1Password' : has('login name') || has('group', 'totp') ? 'KeePass' : 'CSV'
  const entries = rows.map((row) => {
    const entry: Entry = { title: '', more: [] }
    columns.forEach(({ label, id }, i) => {
      const cell = row[i] ?? ''
      const to = COLUMNS[id]
      if (cell === '' || LEFT_OUT.has(id)) return
      if (to === 'changedAt') entry.changedAt = date.parse(cell)
      else if (to === 'code') entry.more?.push([ONE_TIME, cell])
      else if (to === 'fields') entry.notes = [entry.notes, cell].filter((part) => part != null).join('\n')
      else if (to == null || to === 'more') entry.more?.push([label, cell])
      else entry[to] = cell
    })
    return entry
  })
  return { from, entries }
}

function toSecret({ title, username, password, website, notes, more = [], key, changedAt }: Entry): FoundSecret | null {
  const [name, lost] = nameFrom(title !== '' ? title : hostOf(website))
  const lines = [...(lost ? [['Title', title] as [string, string]] : []), ...more].map(([label, value]) => `${label}: ${value}`)
  const rest = (...own: string[]): string => [...own, ...lines, ...((notes ?? '') !== '' ? [notes as string] : [])].join('\n')
  const about = filled([['User name', username], ['Website', website]]).map(([label, value]) => `${label}: ${value}`)
  const at = changedAt != null ? { changedAt } : {}
  const some = (fields: Record<string, string | undefined>): Record<string, string> => Object.fromEntries(filled(Object.entries(fields)))
  if ((key ?? '') !== '') return { name, kind: 'key', fields: some({ value: key, notes: rest(...about) }), ...at }
  if ((password ?? '') !== '') return { name, kind: 'login', fields: some({ username, password, website, notes: rest() }), ...at }
  const note = rest(...about)
  return note !== '' ? { name, kind: 'note', fields: { text: note }, ...at } : null
}

const hostOf = (website = ''): string => website.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/)[0]

/** A name that a pipeline can use, and whether letters of the title are missing from it. */
function nameFrom(title: string): [name: string, lost: boolean] {
  const plain = title.normalize('NFKD').replace(/\p{M}/gu, '')
  const name = plain.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 60).replace(/[^A-Za-z0-9]+$/, '')
  return [name || 'secret', /[^\p{ASCII}]/u.test(plain.replace(/[^\p{L}\p{N}]/gu, ''))]
}
