import * as React from 'react'
import { Link } from 'react-router-dom'
import { Copy, Eye, EyeOff } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { relativeTime } from '@renderer/lib/relative-time'
import { SECRET_FIELDS, type SecretInfo, type SecretUser, type SecretWarning } from '@shared/vault'
import { KIND_LABELS } from './kinds'
import { WarningList } from './Warnings'

/** A value that is shown goes away again by itself. */
const SHOWN_FOR_MS = 60_000

export interface SecretViewProps {
  secret: SecretInfo
  users: SecretUser[]
  warnings: SecretWarning[]
  onEdit: () => void
}

/** One secret. Its values are only fetched when the person asks to see one. */
export function SecretView({ secret, users, warnings, onEdit }: SecretViewProps): React.JSX.Element {
  const [values, setValues] = React.useState<Record<string, string>>({})
  const [deleting, setDeleting] = React.useState(false)
  const [busy, setBusy] = React.useState(false)

  React.useEffect(() => setValues({}), [secret.id, secret.changedAt])
  React.useEffect(() => {
    if (Object.keys(values).length === 0) return
    const timer = setTimeout(() => setValues({}), SHOWN_FOR_MS)
    return () => clearTimeout(timer)
  }, [values])

  async function toggle(field: string): Promise<void> {
    if (field in values) return setValues(({ [field]: _, ...others }) => others)
    try {
      const value = await window.shopfloor.vault.value(secret.id, field)
      setValues((now) => ({ ...now, [field]: value }))
    } catch (err) {
      toast.error('It could not be shown', { description: errorReason(err, 'Please try again.') })
    }
  }

  async function copy(field: string, label: string): Promise<void> {
    try {
      const seconds = await window.shopfloor.vault.copy(secret.id, field)
      toast.success(`${label} copied`, { description: `It is taken off the clipboard after ${seconds} seconds.` })
    } catch (err) {
      toast.error('It could not be copied', { description: errorReason(err, 'Please try again.') })
    }
  }

  async function remove(): Promise<void> {
    setBusy(true)
    try {
      await window.shopfloor.vault.remove(secret.id)
      setDeleting(false)
    } catch (err) {
      toast.error('It could not be deleted', { description: errorReason(err, 'Please try again.') })
    } finally {
      setBusy(false)
    }
  }

  const filled = SECRET_FIELDS[secret.kind].filter(({ id }) => id in secret.shown || secret.hidden.includes(id))
  return (
    <div className="flex flex-col gap-6 p-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <h2 className="break-all font-mono text-lg">{secret.name}</h2>
          <p className="text-sm text-text-muted">{KIND_LABELS[secret.kind]}. Last changed: {relativeTime(secret.secretChangedAt)}</p>
        </div>
        <Button size="sm" variant="secondary" onClick={onEdit}>Change</Button>
        <Button size="sm" variant="ghost" onClick={() => setDeleting(true)}>Delete…</Button>
      </div>
      <dl className="max-w-2xl divide-y divide-border border-y border-border">
        {filled.map(({ id, label, hidden, long }) => {
          const value = hidden ? values[id] : secret.shown[id]
          return (
            <div key={id} className="flex items-start gap-4 py-2.5">
              <dt className="w-40 shrink-0 pt-1 text-sm text-text-muted">{label}</dt>
              <dd className={`min-w-0 flex-1 whitespace-pre-wrap break-all pt-1 text-sm ${hidden || long === true ? 'font-mono' : ''}`}>
                {value ?? <span aria-label="Hidden">••••••••••••</span>}
              </dd>
              {hidden && (
                <Button size="icon" variant="ghost" aria-label={value == null ? `Show ${label}` : `Hide ${label}`} aria-pressed={value != null} onClick={() => void toggle(id)}>
                  {value == null ? <Eye size={16} /> : <EyeOff size={16} />}
                </Button>
              )}
              <Button size="icon" variant="ghost" aria-label={`Copy ${label}`} onClick={() => void copy(id, label)}><Copy size={16} /></Button>
            </div>
          )
        })}
      </dl>
      {warnings.length > 0 && <WarningList label="Warnings" warnings={warnings} />}
      <section aria-label="Used in">
        <h3 className="text-base font-semibold">Used in</h3>
        {users.length === 0 ? (
          <p className="mt-1 text-sm text-text-muted">No pipeline names it</p>
        ) : (
          <ul className="mt-2 max-w-2xl divide-y divide-border">
            {users.map((user) => (
              <li key={`${user.projectId} ${user.pipeline} ${user.step} ${user.ref}`} className="py-2 text-sm">
                <Link className="underline underline-offset-2" to={`/projects/${user.projectId}/pipeline`}>{user.project}, {user.pipeline}</Link>
                <span className="text-text-muted">, step “{user.step}”{user.ref.includes('/') ? `, only ${user.ref.split('/')[1]}` : ''}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Dialog open={deleting} onOpenChange={(open) => { if (!busy) setDeleting(open) }}>
        <DialogContent
          size="sm"
          title={`Delete "${secret.name}"?`}
          footer={
            <>
              <Button variant="ghost" disabled={busy} onClick={() => setDeleting(false)}>Cancel</Button>
              <Button variant="destructive" loading={busy} disabled={busy} onClick={() => void remove()}>Delete</Button>
            </>
          }
        >
          <p className="text-sm">You can’t get it back.{users.length > 0 ? ` ${users.length === 1 ? 'The step that uses it' : `The ${users.length} steps that use it`} will fail.` : ''}</p>
        </DialogContent>
      </Dialog>
    </div>
  )
}

