import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import { NativeSelect } from '@components/ui/NativeSelect'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { LOCK_AFTER, MIN_PASSWORD, type VaultState } from '@shared/vault'
import { SystemUnlock } from './OpenVault'

const inWords = (minutes: number): string => (minutes < 60 ? `${minutes} minutes` : minutes === 60 ? '1 hour' : `${minutes / 60} hours`)

/** How the vault opens and locks. */
export function VaultSettings({ state }: { state: VaultState }): React.JSX.Element {
  const [busy, setBusy] = React.useState(false)
  const [changing, setChanging] = React.useState(false)

  async function change(work: () => Promise<void>): Promise<void> {
    setBusy(true)
    try {
      await work()
    } catch (err) {
      toast.error('This could not be changed', { description: errorReason(err, 'Please try again.') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="Settings of the vault" className="flex flex-col gap-4 p-5">
      <h2 className="text-lg font-bold">Vault</h2>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Locks after
        <NativeSelect value={state.lockAfterMinutes} disabled={busy} onChange={(event) => void change(() => window.shopfloor.vault.setLockAfter(Number(event.target.value)))}>
          {LOCK_AFTER.map((minutes) => <option key={minutes} value={minutes}>{inWords(minutes)}</option>)}
        </NativeSelect>
      </label>
      {state.systemProblem == null || state.systemUnlock ? (
        <SystemUnlock checked={state.systemUnlock} disabled={busy} onChange={(on) => void change(() => window.shopfloor.vault.setSystemUnlock(on))} />
      ) : (
        <p className="text-sm text-text-muted">{state.systemProblem}</p>
      )}
      <Button size="sm" variant="secondary" className="self-start" onClick={() => setChanging(true)}>Change password…</Button>
      {changing && <ChangePassword onClose={() => setChanging(false)} />}
    </section>
  )
}

function ChangePassword({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [old, setOld] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [again, setAgain] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const id = React.useId()

  async function save(event: React.FormEvent): Promise<void> {
    event.preventDefault()
    if (password !== again) return setError('The two new passwords are not the same.')
    setBusy(true)
    setError(null)
    try {
      await window.shopfloor.vault.changePassword(old, password)
      toast.success('The vault has a new password')
      onClose()
    } catch (err) {
      setError(errorReason(err, 'The password could not be changed.'))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent
        size="sm"
        title="Change the password of the vault"
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button type="submit" form={id} loading={busy} disabled={busy || old === '' || password === '' || again === ''}>Change it</Button>
          </>
        }
      >
        <form id={id} className="flex flex-col gap-4" onSubmit={(event) => void save(event)}>
          <Input label="Password now" type="password" autoComplete="off" value={old} onChange={(event) => setOld(event.target.value)} />
          <Input label="New password" type="password" autoComplete="new-password" hint={`At least ${MIN_PASSWORD} characters`} value={password} onChange={(event) => setPassword(event.target.value)} />
          <Input label="New password again" type="password" autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value)} />
          {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
        </form>
      </DialogContent>
    </Dialog>
  )
}
