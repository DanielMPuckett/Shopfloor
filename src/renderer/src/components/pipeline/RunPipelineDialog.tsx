import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { errorReason } from '@renderer/lib/error-reason'
import { titleFromDescription } from '@renderer/lib/task-title'
import { Button } from '../ui/Button'
import { Dialog, DialogContent } from '../ui/Dialog'
import { Textarea } from '../ui/Textarea'

interface RunPipelineDialogProps {
  projectId: string
  pipelineName: string
  onClose: () => void
}

/** Asks what the pipeline should work on, starts it, and opens the run. */
export function RunPipelineDialog({ projectId, pipelineName, onClose }: RunPipelineDialogProps): React.JSX.Element {
  const navigate = useNavigate()
  const [description, setDescription] = React.useState('')
  const [starting, setStarting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  // A task whose run didn't start, so that trying again doesn't make a second one.
  const unstarted = React.useRef<{ taskId: string; description: string } | null>(null)
  const text = description.trim()

  async function start(): Promise<void> {
    if (text === '' || starting) return
    setStarting(true)
    setError(null)
    try {
      if (unstarted.current?.description !== text) {
        const task = await window.shopfloor.tasks.create(projectId, { title: titleFromDescription(text), description: text })
        unstarted.current = { taskId: task.id, description: text }
      }
      const { taskId } = unstarted.current
      await window.shopfloor.runs.submit(taskId, pipelineName)
      navigate(`/projects/${projectId}/tasks?taskId=${taskId}`)
    } catch (err) {
      setError(errorReason(err, 'Could not start the run. Please try again.'))
      setStarting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent
        size="sm"
        title={`Run ${pipelineName}`}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" loading={starting} disabled={starting || text === ''} onClick={() => void start()}>Run</Button>
          </>
        }
      >
        <Textarea
          autoFocus
          label="What should it do?"
          value={description}
          disabled={starting}
          onChange={(e) => setDescription(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault()
              void start()
            }
          }}
        />
        {error != null && <p role="alert" className="mt-2 text-sm text-error [overflow-wrap:anywhere]">{error}</p>}
      </DialogContent>
    </Dialog>
  )
}
