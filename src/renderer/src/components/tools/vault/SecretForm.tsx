import * as React from 'react'
import { Dices, Eye, EyeOff } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { NativeSelect } from '@components/ui/NativeSelect'
import { Textarea } from '@components/ui/Textarea'
import { errorReason } from '@renderer/lib/error-reason'
import { mainField, SECRET_FIELDS, SECRET_KINDS, type SecretInfo, type SecretKind } from '@shared/vault'
import { KIND_LABELS } from './kinds'

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_.!'

/** 24 letters and digits, without those that look alike. */
export function newPassword(): string {
  let password = ''
  while (password.length < 24) {
    // Leaves out what would make the first letters of the list more likely
    const [byte] = crypto.getRandomValues(new Uint8Array(1))
    if (byte < Math.floor(256 / LETTERS.length) * LETTERS.length) password += LETTERS[byte % LETTERS.length]
  }
  return password
}

export interface SecretFormProps {
  /** The one to change, or nothing for a new one. */
  secret?: SecretInfo
  /** What to start a new one with. */
  given?: string
  onSaved: (secret: SecretInfo) => void
  onCancel: () => void
}

/** Adds a secret or changes one. A hidden value that is there already is not shown: leaving it empty keeps it. */
export function SecretForm({ secret, given = '', onSaved, onCancel }: SecretFormProps): React.JSX.Element {
  const [kind, setKind] = React.useState<SecretKind>(secret?.kind ?? (given.includes('\n') ? 'note' : 'key'))
  const [name, setName] = React.useState(secret?.name ?? '')
  const [fields, setFields] = React.useState<Record<string, string>>(() => secret?.shown ?? (given !== '' ? { [mainField(kind)]: given } : {}))
  const [cleared, setCleared] = React.useState<string[]>([])
  const [seen, setSeen] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function save(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    setBusy(true)
    setError(null)
    // The fields of another kind may be filled in from before
    const own = Object.fromEntries(SECRET_FIELDS[kind].flatMap(({ id, hidden }) => (cleared.includes(id) ? [[id, '']] : fields[id] != null && !(hidden && secret != null && fields[id] === '') ? [[id, fields[id]]] : [])))
    try {
      const { vault } = window.shopfloor
      onSaved(secret == null ? await vault.add({ name: name.trim(), kind, fields: own }) : await vault.edit(secret.id, { name: name.trim(), fields: own }))
    } catch (err) {
      setError(errorReason(err, 'The secret could not be saved.'))
      setBusy(false)
    }
  }

  return (
    <form aria-label={secret == null ? 'New secret' : `Change ${secret.name}`} className="flex max-w-lg flex-col gap-4 p-5" onSubmit={(event) => void save(event)}>
      <h2 className="text-lg font-bold">{secret == null ? 'New secret' : `Change ${secret.name}`}</h2>
      {secret == null && (
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Kind
          <NativeSelect value={kind} onChange={(event) => {
            const next = event.target.value as SecretKind
            // What was typed as the secret stays the secret
            setFields((now) => ({ ...now, [mainField(next)]: now[mainField(kind)] ?? '' }))
            setKind(next)
          }}>
            {SECRET_KINDS.map((id) => <option key={id} value={id}>{KIND_LABELS[id]}</option>)}
          </NativeSelect>
        </label>
      )}
      <Input label="Name" autoFocus className="font-mono" placeholder="deploy-key" hint="Pipelines ask for it by this name" value={name} onChange={(event) => setName(event.target.value)} />
      {SECRET_FIELDS[kind].map(({ id, label, hidden, long }) => {
        const isKept = hidden && secret?.hidden.includes(id) === true
        const common = {
          label,
          value: fields[id] ?? '',
          autoComplete: 'off',
          placeholder: isKept ? (cleared.includes(id) ? 'Will be empty' : 'Stays as it is') : undefined,
          onChange: ({ target }: { target: { value: string } }) => {
            setCleared((now) => now.filter((other) => other !== id))
            setFields((now) => ({ ...now, [id]: target.value }))
          }
        }
        const empty = isKept && id !== mainField(kind) && !cleared.includes(id) && (
          <Button type="button" size="sm" variant="ghost" className="self-start" aria-label={`Empty ${label}`} onClick={() => {
            setFields((now) => ({ ...now, [id]: '' }))
            setCleared((now) => [...now, id])
          }}>
            Empty
          </Button>
        )
        if (long === true) {
          return (
            <div key={id} className="flex flex-col gap-1">
              <Textarea {...common} rows={id === 'notes' ? 2 : 4} spellCheck={false} className="font-mono" />
              {empty}
            </div>
          )
        }
        return (
          <div key={id} className="flex items-end gap-2">
            <div className="min-w-0 flex-1"><Input {...common} type={hidden && !seen ? 'password' : 'text'} className={hidden ? 'font-mono' : undefined} /></div>
            {hidden && (
              <>
                <Button type="button" size="icon" variant="ghost" aria-label={seen ? `Hide ${label}` : `Show ${label}`} aria-pressed={seen} onClick={() => setSeen(!seen)}>
                  {seen ? <EyeOff size={16} /> : <Eye size={16} />}
                </Button>
                {empty}
                {kind === 'login' && (
                  <Button type="button" variant="secondary" leftIcon={<Dices size={14} aria-hidden="true" />} onClick={() => {
                    setFields((now) => ({ ...now, [id]: newPassword() }))
                    setSeen(true)
                  }}>
                    Make one
                  </Button>
                )}
              </>
            )}
          </div>
        )
      })}
      {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" loading={busy} disabled={busy || name.trim() === ''}>Save</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}
