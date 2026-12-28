import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { X } from 'lucide-react'
import { errorReason } from '@renderer/lib/error-reason'
import { isGoing, type FollowedRun } from '@renderer/lib/use-followed-run'
import { GateControl, pauseToGatePrompt, TakeOverButton } from '../GateControl'
import { Button } from '../ui/Button'
import { StateLabel, type WorkState } from '../ui/StateLabel'
import { toast } from '../ui/Toast'

interface FollowedRunBarProps {
  followed: FollowedRun
  projectId: string
  projectPath: string
  onAnswered: () => void
  onClose: () => void
}

function outcome({ run, pauses }: FollowedRun): [WorkState, string] {
  if (pauses.length > 0) return ['needs-you', 'Needs you']
  if (run.status === 'queued') return ['waiting', 'Waiting for another run']
  if (isGoing(run)) return ['running', 'Running']
  if (run.stopped) return ['waiting', 'Stopped']
  if (run.status === 'failed') return ['failed', 'Failed']
  return ['done', run.noChanges ? 'Finished without changing anything' : 'Done']
}

/** The run shown on the flowchart: what it is doing, and what it needs from the person. */
export function FollowedRunBar({ followed, projectId, projectPath, onAnswered, onClose }: FollowedRunBarProps): React.JSX.Element {
  const navigate = useNavigate()
  const { run, steps, pauses } = followed
  const [state, label] = outcome(followed)
  const paused = new Set(pauses.map((p) => p.stepName))
  const running = [...steps.values()].filter((s) => s.status === 'running' && !paused.has(s.stepName))

  return (
    <section aria-label="Run" className="shrink-0 border-t border-border bg-bg-subtle px-4 py-2">
      <div className="flex items-center gap-3 text-sm">
        <StateLabel state={state}>{label}</StateLabel>
        <span className="min-w-0 flex-1 truncate font-medium" title={run.taskTitle}>{run.taskTitle}</span>
        <Button size="sm" variant="ghost" onClick={() => navigate(`/projects/${projectId}/tasks?taskId=${run.taskId}`)}>
          Open run
        </Button>
        {isGoing(run) ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              window.shopfloor.runs.stop(run.id, projectPath).then(onAnswered, (err: unknown) =>
                toast.error('Could not stop the run', { description: errorReason(err, 'Please try again.') })
              )
            }}
          >
            Stop run
          </Button>
        ) : (
          <button type="button" aria-label="Close run" onClick={onClose} className="rounded-md p-1 text-text-muted hover:text-text">
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {isGoing(run) && running.map((step) => (
        <div key={step.id} className="mt-2 flex items-center gap-3 text-sm">
          <span className="truncate">{step.stepName}</span>
          <TakeOverButton runId={run.id} stepName={step.stepName} />
        </div>
      ))}
      {pauses.map((pause) => (
        <div key={pause.id} className="mt-2">
          <h3 className="mb-1 text-sm font-medium">{pause.stepName}</h3>
          <GateControl
            projectId={projectId}
            runId={run.id}
            stepName={pause.stepName}
            gatePrompt={pauseToGatePrompt(pause)}
            onResolved={onAnswered}
          />
        </div>
      ))}
      {run.error != null && !run.stopped && <p role="alert" className="mt-1 text-sm text-error [overflow-wrap:anywhere]">{run.error}</p>}
    </section>
  )
}
