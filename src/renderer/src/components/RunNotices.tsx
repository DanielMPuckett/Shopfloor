import * as React from 'react'
import { Button } from '@components/ui/Button'
import { toast } from '@components/ui/Toast'
import type { Run } from '@shared/ipc-types'

const bar: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '1rem',
  padding: '8px 16px',
  fontSize: 'var(--text-xs)',
  color: 'var(--color-text-muted)',
  borderBottom: '1px solid var(--color-border)'
}

interface RunNoticeProps {
  run: Run
  projectPath: string
}

/** Runs one action at a time, and reports the one that fails. */
function useAction(): [string | null, (name: string, action: () => Promise<unknown>) => void] {
  const [running, setRunning] = React.useState<string | null>(null)
  const start = (name: string, action: () => Promise<unknown>): void => {
    setRunning(name)
    action()
      .catch((err: unknown) => toast.error(`${name} failed`, { description: err instanceof Error ? err.message : String(err) }))
      .finally(() => setRunning(null))
  }
  return [running, start]
}

/** Offers to stop a run that hasn't ended. */
export function StopRunBar({ run, projectPath }: RunNoticeProps): React.JSX.Element {
  const [running, start] = useAction()
  return (
    <div style={bar}>
      <span>
        {run.status === 'queued'
          ? 'This run is waiting for another run to finish.'
          : 'If you stop this run, its work so far is kept on its own branch.'}
      </span>
      <Button
        variant="outline"
        size="sm"
        loading={running != null}
        onClick={() => start('Stop run', () => window.shopfloor.runs.stop(run.id, projectPath))}
        data-testid="stop-run"
      >
        Stop run
      </Button>
    </div>
  )
}

/** Says which branch a run's work is on. Unfinished work can be opened or deleted. */
export function RunBranchBar({
  run,
  projectPath,
  onDeleted
}: RunNoticeProps & { onDeleted: () => void }): React.JSX.Element {
  const [running, start] = useAction()
  const [confirming, setConfirming] = React.useState(false)
  const unfinished = run.status === 'failed'

  return (
    <div style={bar} data-testid="run-branch">
      <span style={{ overflowWrap: 'anywhere' }}>
        {unfinished ? 'The unfinished work of this run' : 'This run\u2019s work'} is on the branch <code>{run.branchName}</code>.
      </span>
      {unfinished && !confirming && (
        <span style={{ display: 'flex', gap: '0.5rem', flexShrink: 0 }}>
          <Button
            variant="outline"
            size="sm"
            loading={running != null}
            onClick={() => start('Open folder', () => window.shopfloor.runs.openWork(run.id, projectPath))}
            data-testid="open-work"
          >
            Open folder
          </Button>
          <Button variant="outline" size="sm" onClick={() => setConfirming(true)} data-testid="delete-work">
            Delete work
          </Button>
        </span>
      )}
      {unfinished && confirming && (
        <span style={{ display: 'flex', gap: '0.5rem', flexShrink: 0 }}>
          <Button
            variant="destructive"
            size="sm"
            loading={running != null}
            onClick={() => start('Delete work', () => window.shopfloor.runs.deleteWork(run.id, projectPath).then(onDeleted))}
            data-testid="confirm-delete-work"
          >
            Delete it for good
          </Button>
          <Button variant="outline" size="sm" disabled={running != null} onClick={() => setConfirming(false)}>
            Keep it
          </Button>
        </span>
      )}
    </div>
  )
}
