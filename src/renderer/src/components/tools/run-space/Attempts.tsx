import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { errorReason } from '@renderer/lib/error-reason'
import type { Allowance, RunSpaceLimits, RunSpaceRecord } from '@shared/run-space'

const CAN: Record<Allowance['list'], string> = { read: 'read', write: 'read and change', network: 'reach' }

/** What a command tried outside its limits. A person can allow one of them, for all later commands. */
export function Attempts({ record, limits, disabled, allow }: { record: RunSpaceRecord; limits: RunSpaceLimits; disabled: boolean; allow: (allowance: Allowance) => Promise<void> }): React.JSX.Element | null {
  const [asking, setAsking] = React.useState<Allowance | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  if (record.blocked.length === 0) return null

  async function confirm(allowance: Allowance): Promise<void> {
    setSaving(true)
    setError(null)
    try {
      await allow(allowance)
      setAsking(null)
    } catch (err) {
      setError(errorReason(err, 'The limits could not be saved.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section aria-label="Blocked attempts" className="shrink-0 border-t border-border">
      <h2 className="px-5 pb-1 pt-4 text-lg font-bold">Blocked attempts</h2>
      <ul className="divide-y divide-border">
        {record.blocked.map(({ target, detail, program, times, kind, at, allow: allowance }) => (
          <li key={`${kind} ${target} ${detail} ${program ?? ''} ${at}`} className="flex items-center gap-4 px-5 py-3">
            <div className="min-w-0 flex-1">
              <p className="break-all font-mono text-xs">{target}</p>
              <p className="text-sm text-text-muted">{[detail, program, times > 1 ? `${times} times` : null].filter((part) => part != null).join(' · ')}</p>
            </div>
            {allowance == null ? (
              <span className="shrink-0 text-xs text-text-muted">Always blocked</span>
            ) : limits[allowance.list].includes(allowance.entry) ? (
              <span className="shrink-0 text-xs text-text-muted">Allowed now</span>
            ) : (
              <Button size="sm" variant="secondary" disabled={disabled} aria-label={`Allow ${target}`} onClick={() => setAsking(allowance)}>Allow…</Button>
            )}
          </li>
        ))}
      </ul>
      {record.moreBlocked > 0 && <p className="px-5 py-3 text-sm text-text-muted">And {record.moreBlocked} more</p>}
      <Dialog open={asking != null} onOpenChange={(open) => { if (!open) setAsking(null) }}>
        {asking != null && (
          <DialogContent
            size="sm"
            title="Allow this from now on?"
            footer={
              <>
                <Button variant="ghost" onClick={() => setAsking(null)}>Cancel</Button>
                <Button loading={saving} disabled={saving} onClick={() => void confirm(asking)}>Allow</Button>
              </>
            }
          >
            <p className="text-sm">Every later command in this project’s run space, also those of pipelines and agents, can then {CAN[asking.list]}:</p>
            <p className="my-3 break-all font-mono text-xs">{asking.entry}</p>
            {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
          </DialogContent>
        )}
      </Dialog>
    </section>
  )
}
