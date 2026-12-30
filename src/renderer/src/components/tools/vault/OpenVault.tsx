import * as React from 'react'
import { Fingerprint, LockOpen } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { Hint } from '@components/ui/Hint'
import { Input } from '@components/ui/Input'
import { errorReason } from '@renderer/lib/error-reason'
import { MIN_PASSWORD, type VaultState } from '@shared/vault'

/** Runs one thing at a time, and shows what went wrong. */
function useWork(): { busy: boolean; error: string | null; setError: (text: string | null) => void; work: (act: () => Promise<void>) => Promise<void> } {
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const work = async (act: () => Promise<void>): Promise<void> => {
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
  return { busy, error, setError, work }
}

/** Opens the vault, on its own screen and where a run waits for it. */
export function UnlockForm({ state, autoFocus = false }: { state: VaultState; autoFocus?: boolean }): React.JSX.Element {
  const [password, setPassword] = React.useState('')
  const { busy, error, work } = useWork()
  return (
    <form
      aria-label="Unlock the vault"
      className="flex w-full max-w-sm flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        void work(async () => {
          await window.shopfloor.vault.unlock(password)
          setPassword('')
        })
      }}
    >
      <Input label="Password of the vault" type="password" autoComplete="off" autoFocus={autoFocus} value={password} error={error ?? undefined} onChange={(event) => setPassword(event.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy} disabled={busy || password === ''} leftIcon={<LockOpen size={14} aria-hidden="true" />}>Unlock</Button>
        {state.systemUnlock && (
          <Button type="button" variant="secondary" disabled={busy} leftIcon={<Fingerprint size={14} aria-hidden="true" />} onClick={() => void work(() => window.shopfloor.vault.unlockWithSystem())}>
            Unlock with this computer
          </Button>
        )}
      </div>
    </form>
  )
}

export function CreateForm({ state }: { state: VaultState }): React.JSX.Element {
  const [password, setPassword] = React.useState('')
  const [again, setAgain] = React.useState('')
  const [withSystem, setWithSystem] = React.useState(false)
  const { busy, error, setError, work } = useWork()
  return (
    <form
      aria-label="Make a vault"
      className="flex w-full max-w-sm flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (password !== again) return setError('The two passwords are not the same.')
        void work(() => window.shopfloor.vault.create(password, withSystem))
      }}
    >
      <Input label="New password" type="password" autoComplete="new-password" hint={`At least ${MIN_PASSWORD} characters. A few words work well.`} value={password} onChange={(event) => setPassword(event.target.value)} />
      <Input label="The same password again" type="password" autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value)} />
      {state.systemProblem == null && <SystemUnlock checked={withSystem} disabled={busy} onChange={setWithSystem} />}
      <p className="text-sm">If you forget this password, nobody can open the vault for you.</p>
      {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
      <Button type="submit" className="self-start" loading={busy} disabled={busy || password === '' || again === ''}>Make the vault</Button>
    </form>
  )
}

export function SystemUnlock({ checked, disabled, onChange }: { checked: boolean; disabled: boolean; onChange: (on: boolean) => void }): React.JSX.Element {
  return (
    <div className="flex items-center gap-1 text-sm">
      <label className="flex cursor-pointer items-center gap-2">
        <input type="checkbox" className="accent-accent" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
        This computer may open it
      </label>
      <Hint label="opening with this computer">Your system then keeps a key to the vault for your user account. A Mac with Touch ID asks for your fingerprint. Whoever can use your account can open the vault.</Hint>
    </div>
  )
}

/** What stands in for the secrets while the vault can't be read. */
export function OpenVault({ state }: { state: VaultState }): React.JSX.Element {
  const { busy, error, work } = useWork()
  if (state.damage != null) {
    return (
      <div className="flex max-w-lg flex-col gap-4">
        <h2 className="text-lg font-bold">The vault can’t be read</h2>
        <p role="alert" className="text-sm">{state.damage.message}</p>
        {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
        {state.damage.secondCopy && <Button className="self-start" loading={busy} disabled={busy} onClick={() => void work(() => window.shopfloor.vault.useSecondCopy())}>Use the second copy</Button>}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-bold">{state.exists ? 'The vault is locked' : 'Make your vault'}</h2>
      {state.exists ? <UnlockForm state={state} autoFocus /> : <CreateForm state={state} />}
    </div>
  )
}
