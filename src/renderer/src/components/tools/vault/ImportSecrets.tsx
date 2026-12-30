import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { StateLabel } from '@components/ui/StateLabel'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import type { ImportPreview } from '@shared/vault'
import { KIND_LABELS } from './kinds'

const secretsIn = (count: number): string => (count === 1 ? '1 secret' : `${count} secrets`)

export interface ImportSecretsProps {
  /** What was read, or that the file asks for its password first. */
  found: ImportPreview | 'password'
  onClose: () => void
}

/** Shows what is in an export, and adds what the person leaves chosen. */
export function ImportSecrets({ found, onClose }: ImportSecretsProps): React.JSX.Element {
  const [preview, setPreview] = React.useState<ImportPreview | null>(found === 'password' ? null : found)
  const [chosen, setChosen] = React.useState<Set<number>>(() => (found === 'password' ? new Set() : withoutSame(found)))
  const [password, setPassword] = React.useState('')
  const [added, setAdded] = React.useState<number | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function work(act: () => Promise<void>): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await act()
    } catch (err) {
      setError(errorReason(err, 'This did not work. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  const problem = error != null && <p role="alert" className="text-sm text-error">{error}</p>
  if (preview == null) {
    return (
      <form
        aria-label="Open the export"
        className="flex max-w-sm flex-col gap-4 p-5"
        onSubmit={(event) => {
          event.preventDefault()
          void work(async () => {
            const read = await window.shopfloor.vault.openImport(password)
            setPassword('')
            setChosen(withoutSame(read))
            setPreview(read)
          })
        }}
      >
        <h2 className="text-lg font-bold">Import</h2>
        <Input label="Password of the export" type="password" autoComplete="off" autoFocus value={password} onChange={(event) => setPassword(event.target.value)} />
        {problem}
        <div className="flex gap-2">
          <Button type="submit" loading={busy} disabled={busy || password === ''}>Open</Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
        </div>
      </form>
    )
  }
  if (added != null) {
    return (
      <div className="flex max-w-lg flex-col gap-4 p-5">
        <h2 className="text-lg font-bold">{secretsIn(added)} added</h2>
        <p className="text-sm">Anyone can read the passwords in <span className="break-all font-mono">{preview.file}</span>. Delete it if you don’t need it any more.</p>
        {problem}
        <div className="flex gap-2">
          <Button variant="destructive" loading={busy} disabled={busy} onClick={() => void work(async () => {
            await window.shopfloor.vault.deleteImported()
            toast.success(`${preview.file} deleted`)
            onClose()
          })}>
            Delete the file
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onClose}>Keep it</Button>
        </div>
      </div>
    )
  }

  const { items, empty } = preview
  const toggle = (i: number): void => setChosen((now) => {
    const next = new Set(now)
    if (!next.delete(i)) next.add(i)
    return next
  })
  return (
    <div className="flex flex-col gap-4 p-5">
      <div>
        <h2 className="text-lg font-bold">Import</h2>
        <p className="text-sm text-text-muted">
          {secretsIn(items.length)} in <span className="break-all font-mono">{preview.file}</span>{preview.from === 'CSV' ? '' : `, ${preview.from}`}{empty > 0 ? `. ${empty === 1 ? 'One entry was' : `${empty} entries were`} empty` : ''}
        </p>
      </div>
      <ul aria-label="Secrets in the file" className="max-w-3xl divide-y divide-border border-y border-border">
        {items.map((item, i) => (
          <li key={i}>
            <label className="flex cursor-pointer items-center gap-3 py-2 text-sm hover:bg-accent-subtle">
              <input type="checkbox" className="accent-accent" aria-label={`Add ${item.name}`} checked={chosen.has(i)} disabled={busy} onChange={() => toggle(i)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono" title={item.name}>{item.name}</span>
                <span className="block truncate text-xs text-text-muted">{[KIND_LABELS[item.kind], item.username, item.website].filter((part) => part != null).join(', ')}</span>
              </span>
              {item.same != null && <StateLabel state="waiting" className="shrink-0 text-xs">Same as {item.same}</StateLabel>}
            </label>
          </li>
        ))}
      </ul>
      {problem}
      <div className="flex gap-2">
        <Button loading={busy} disabled={busy || chosen.size === 0} onClick={() => void work(async () => {
          const count = await window.shopfloor.vault.addImported([...chosen].sort((a, b) => a - b))
          if (found !== 'password') return setAdded(count)
          // Nobody can read that file, so it can stay
          toast.success(`${secretsIn(count)} added`)
          onClose()
        })}>
          Add {secretsIn(chosen.size)}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
      </div>
    </div>
  )
}

const withoutSame = ({ items }: ImportPreview): Set<number> => new Set(items.flatMap(({ same }, i) => (same == null ? [i] : [])))
