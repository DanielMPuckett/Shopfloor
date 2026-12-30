import { SECRET_FIELDS, type StoredSecret } from '../../shared/vault'

/** In the format of Bitwarden, which 1Password, KeePassXC and others read too. */
export function toBitwarden(secrets: StoredSecret[]): string {
  const items = secrets.map(({ id, name, kind, fields, createdAt, changedAt }) => ({
    id,
    organizationId: null,
    folderId: null,
    collectionIds: null,
    reprompt: 0,
    favorite: false,
    name,
    creationDate: new Date(createdAt).toISOString(),
    revisionDate: new Date(changedAt).toISOString(),
    ...(kind === 'login'
      ? {
          type: 1,
          notes: fields['notes'] ?? null,
          login: { username: fields['username'] ?? null, password: fields['password'] ?? null, totp: null, uris: (fields['website'] ?? '') !== '' ? [{ match: null, uri: fields['website'] }] : [] }
        }
      : {
          type: 2,
          secureNote: { type: 0 },
          notes: fields[kind === 'note' ? 'text' : 'notes'] ?? null,
          fields: kind === 'note' ? [] : SECRET_FIELDS[kind].filter((field) => field.id !== 'notes' && (fields[field.id] ?? '') !== '').map((field) => ({ name: field.label, value: fields[field.id], type: field.hidden ? 1 : 0, linkedId: null }))
        })
  }))
  return JSON.stringify({ encrypted: false, folders: [], items }, null, 2)
}

/** With the columns of 1Password, for everything that reads tables. */
export function toCsv(secrets: StoredSecret[]): string {
  return stringify([
    ['Title', 'Url', 'Username', 'Password', 'Notes'],
    ...secrets.map(({ name, kind, fields }) => {
      if (kind === 'login') return [name, fields['website'], fields['username'], fields['password'], fields['notes']]
      if (kind === 'key') return [name, '', '', fields['value'], fields['notes']]
      if (kind === 'note') return [name, '', '', '', fields['text']]
      return [name, '', '', fields['passphrase'], SECRET_FIELDS.certificate.filter(({ id }) => id !== 'passphrase' && (fields[id] ?? '') !== '').map(({ id, label }) => `${label}:\n${fields[id]}`).join('\n\n')]
    })
  ])
}

/** Each cell is in quotes, so a comma or a line break in a password stays part of it. */
const stringify = (rows: Array<Array<string | undefined>>): string => rows.map((row) => row.map((cell = '') => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\r\n') + '\r\n'
