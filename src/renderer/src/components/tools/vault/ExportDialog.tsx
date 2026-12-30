import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { MIN_PASSWORD, type ExportFormat } from '@shared/vault'

const FORMATS: ReadonlyArray<{ id: ExportFormat; label: string }> = [
  { id: 'encrypted', label: 'Encrypted, for Shopfloor' },
  { id: 'json', label: 'Readable, for Bitwarden, 1Password or KeePassXC (JSON)' },
  { id: 'csv', label: 'Readable, as a table (CSV)' }
]

export function ExportDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [format, setFormat] = React.useState<ExportFormat>('encrypted')
  const [own, setOwn] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [again, setAgain] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const id = React.useId()
  const encrypted = format === 'encrypted'

  async function save(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    if (encrypted && password !== again) return setError('The two passwords of the export are not the same.')
    setBusy(true)
    setError(null)
    try {
      const path = await window.shopfloor.vault.exportTo(format, own, encrypted ? password : undefined)
      if (path != null) {
        toast.success('Exported', { description: path })
        return onClose()
      }
    } catch (err) {
      setError(errorReason(err, 'The export could not be saved.'))
    }
    setBusy(false)
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent
        size="sm"
        title="Export every secret"
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button type="submit" form={id} loading={busy} disabled={busy || own === '' || (encrypted && (password === '' || again === ''))}>{encrypted ? 'Export…' : 'Export readable…'}</Button>
          </>
        }
      >
        <form id={id} className="flex flex-col gap-4" onSubmit={(event) => void save(event)}>
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend className="mb-2 font-medium">Format</legend>
            {FORMATS.map(({ id: value, label }) => (
              <label key={value} className="flex cursor-pointer items-center gap-2">
                <input type="radio" name={`${id}-format`} className="accent-accent" checked={format === value} disabled={busy} onChange={() => setFormat(value)} />
                {label}
              </label>
            ))}
          </fieldset>
          {!encrypted && (
            <p role="alert" className="text-sm text-warning">Anyone who gets this file can read every password in it. Delete it as soon as you have used it, or choose the encrypted one.</p>
          )}
          <Input label="Password of the vault" type="password" autoComplete="off" value={own} onChange={(event) => setOwn(event.target.value)} />
          {encrypted && (
            <>
              <Input label="Password for the export" type="password" autoComplete="new-password" hint={`At least ${MIN_PASSWORD} characters`} value={password} onChange={(event) => setPassword(event.target.value)} />
              <Input label="Password for the export again" type="password" autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value)} />
            </>
          )}
          {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
        </form>
      </DialogContent>
    </Dialog>
  )
}
