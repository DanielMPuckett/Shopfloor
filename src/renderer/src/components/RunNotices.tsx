import * as React from 'react'
import { Button } from '@components/ui/Button'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { useNavigate } from 'react-router-dom'
import type { Run, RunFile } from '@shared/ipc-types'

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
      .catch((err: unknown) => toast.error(`${name} failed`, { description: errorReason(err, String(err)) }))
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

const ADD = 'Add to project'
const MAX_FILES_SHOWN = 5

const hasPullRequest = (run: Run): boolean => /\/pull\/\d+$/.test(run.branchUrl ?? '')

function describeFiles(files: RunFile[]): string {
  const names = files
    .slice(0, MAX_FILES_SHOWN)
    .map((file) => `${file.path} (${file.empty ? 'added, but empty' : file.change})`)
  const more = files.length - names.length
  return `Files: ${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`
}

/** Says which branch a run's work is on, and opens it. Unfinished work can also be deleted. */
export function RunBranchBar({
  run,
  projectPath,
  projectId,
  onDeleted,
  onAdded
}: RunNoticeProps & { projectId: string; onDeleted: () => void; onAdded: () => void }): React.JSX.Element {
  const navigate = useNavigate()
  const [running, start] = useAction()
  const [confirming, setConfirming] = React.useState(false)
  const [files, setFiles] = React.useState<RunFile[] | null>(null)
  const unfinished = run.status === 'failed'
  const inProject = files?.length === 0
  // Work with a pull request gets into the project by merging that.
  const canAdd = !unfinished && !hasPullRequest(run) && files != null && !inProject

  async function add(): Promise<void> {
    const branch = await window.shopfloor.runs.addToProject(run.id, projectPath)
    setFiles([])
    toast.success(`Added to ${branch} in your project`)
    onAdded()
  }

  React.useEffect(() => {
    let current = true
    window.shopfloor.runs.listFiles(run.id, projectPath).then(
      (found) => current && setFiles(found),
      () => {} // E.g. the branch was deleted by hand. "Open folder" says what is wrong.
    )
    return () => {
      current = false
    }
  }, [run.id, projectPath])

  return (
    <div style={bar} data-testid="run-branch">
      <span style={{ overflowWrap: 'anywhere' }}>
        {inProject ? (
          <>Your project has this run&rsquo;s work. It is also on the branch <code>{run.branchName}</code>.</>
        ) : (
          <>
            {unfinished ? 'The unfinished work of this run' : 'This run\u2019s work'} is on the branch <code>{run.branchName}</code>, not in
            your project folder.
            {files != null && <span data-testid="run-files"> {describeFiles(files)}</span>}
          </>
        )}
      </span>
      {!confirming && (
        <span style={{ display: 'flex', gap: '0.5rem', flexShrink: 0 }}>
          {canAdd && (
            <Button size="sm" loading={running === ADD} disabled={running != null} onClick={() => start(ADD, add)}>
              {ADD}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            loading={running != null}
            onClick={() => start('Open folder', () => window.shopfloor.runs.openWork(run.id, projectPath))}
            data-testid="open-work"
          >
            Open folder
          </Button>
          {run.branchUrl != null && (
            <Button variant="outline" size="sm" asChild>
              <a href={run.branchUrl} target="_blank" rel="noreferrer">
                {hasPullRequest(run) ? 'Open pull request' : 'Open branch'}
              </a>
            </Button>
          )}
          {!unfinished && (
            <Button variant="outline" size="sm" onClick={() => navigate(`/projects/${projectId}/runs/${run.id}/exercise`)}>
              Exercise
            </Button>
          )}
          {unfinished && (
            <Button variant="outline" size="sm" onClick={() => setConfirming(true)} data-testid="delete-work">
              Delete work
            </Button>
          )}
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
