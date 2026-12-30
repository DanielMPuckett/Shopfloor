import * as React from 'react'
import { Button } from '@components/ui/Button'
import { StateLabel } from '@components/ui/StateLabel'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import type { SecretInfo, SecretWarning } from '@shared/vault'

const LABELS: Readonly<Record<SecretWarning['kind'], string>> = { weak: 'Weak', reused: 'Reused', old: 'Old' }

async function dismiss({ secretId, kind }: SecretWarning, dismissed: boolean): Promise<void> {
  try {
    await window.shopfloor.vault.dismissWarning(secretId, kind, dismissed)
  } catch (err) {
    toast.error('The warning could not be changed', { description: errorReason(err, 'Please try again.') })
  }
}

export interface WarningListProps {
  label: string
  warnings: SecretWarning[]
  /** With these, each warning says whose it is, and opens it. */
  secrets?: SecretInfo[]
  onOpen?: (id: string) => void
}

export function WarningList({ label, warnings, secrets, onOpen }: WarningListProps): React.JSX.Element {
  return (
    <ul aria-label={label} className="max-w-3xl divide-y divide-border border-y border-border">
      {warnings.map((warning) => {
        const name = secrets?.find(({ id }) => id === warning.secretId)?.name
        return (
          <li key={`${warning.secretId} ${warning.kind}`} className="flex items-center gap-4 py-2.5 text-sm">
            <StateLabel state={warning.dismissed ? 'waiting' : 'needs-you'} className="w-20 shrink-0">{LABELS[warning.kind]}</StateLabel>
            <span className="min-w-0 flex-1">
              {name != null && (
                <button type="button" className="mr-3 max-w-full truncate align-bottom font-mono underline underline-offset-2" onClick={() => onOpen?.(warning.secretId)}>{name}</button>
              )}
              {warning.reason}
            </span>
            <Button size="sm" variant="ghost" aria-label={`${warning.dismissed ? 'Bring back' : 'Dismiss'}: ${name ?? ''} ${LABELS[warning.kind]}`} onClick={() => void dismiss(warning, !warning.dismissed)}>
              {warning.dismissed ? 'Bring back' : 'Dismiss'}
            </Button>
          </li>
        )
      })}
    </ul>
  )
}

/** Every warning about the secrets in the vault. */
export function Warnings({ warnings, secrets, onOpen }: { warnings: SecretWarning[]; secrets: SecretInfo[]; onOpen: (id: string) => void }): React.JSX.Element {
  const current = warnings.filter(({ dismissed }) => !dismissed)
  const dismissed = warnings.filter(({ dismissed }) => dismissed)
  return (
    <div className="flex flex-col gap-4 p-5">
      <h2 className="text-lg font-bold">Warnings</h2>
      {current.length > 0 ? <WarningList label="Warnings" warnings={current} secrets={secrets} onOpen={onOpen} /> : <p className="text-sm text-text-muted">Nothing to warn about</p>}
      {dismissed.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-text-muted">Dismissed ({dismissed.length})</summary>
          <div className="mt-3"><WarningList label="Dismissed" warnings={dismissed} secrets={secrets} onOpen={onOpen} /></div>
        </details>
      )}
    </div>
  )
}
