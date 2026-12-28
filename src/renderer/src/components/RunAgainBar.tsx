import * as React from 'react'
import { RotateCcw } from 'lucide-react'
import type { Run } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { PipelineSelect } from '@components/PipelineSelect'
import { errorReason } from '@renderer/lib/error-reason'
import { usePipelineChoice } from '@renderer/lib/use-pipeline-choice'

interface RunAgainBarProps {
  run: Run
  projectId: string
  projectPath: string
  onStarted: () => void
}

/** Runs a finished task again, with the same pipeline unless another is chosen. */
export function RunAgainBar({ run, projectId, projectPath, onStarted }: RunAgainBarProps): React.JSX.Element {
  const pipeline = usePipelineChoice(projectId, projectPath, run.pipelineName)
  const [starting, setStarting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function start(): Promise<void> {
    setStarting(true)
    setError(null)
    try {
      await window.shopfloor.runs.submit(run.taskId, pipeline.name)
      onStarted()
    } catch (err) {
      setError(errorReason(err, 'Could not start the run. Please try again.'))
    } finally {
      setStarting(false)
    }
  }

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-b border-border px-4 py-2">
      {error != null && <p role="alert" className="flex-1 text-xs text-error [overflow-wrap:anywhere]">{error}</p>}
      <PipelineSelect choice={pipeline} disabled={starting} />
      <Button variant="outline" size="sm" leftIcon={<RotateCcw size={14} />} loading={starting} disabled={starting} onClick={() => void start()}>
        Run again
      </Button>
    </div>
  )
}
