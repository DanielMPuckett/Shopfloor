import * as React from 'react'
import { AttachedItems } from '@components/items/AttachedItems'
import { PipelineSelect } from '@components/PipelineSelect'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import { Textarea } from '@components/ui/Textarea'
import { errorReason } from '@renderer/lib/error-reason'
import { usePipelineChoice } from '@renderer/lib/use-pipeline-choice'
import { FieldInputs, type FieldValues } from './FieldInputs'
import type { BoardTask } from './TaskCard'

export interface TaskDialogProps {
  item: BoardTask
  /** After anything was saved. */
  onChanged: () => void
  onClose: () => void
}

/** A task's text, and the pipeline to start it with. */
export function TaskDialog({ item: { task, project, board }, onChanged, onClose }: TaskDialogProps): React.JSX.Element {
  const [title, setTitle] = React.useState(task.title)
  const [description, setDescription] = React.useState(task.description)
  const [atFirst] = React.useState<FieldValues>(task.fields ?? {})
  const [fields, setFields] = React.useState(atFirst)
  const [busy, setBusy] = React.useState<'save' | 'start' | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const pipeline = usePipelineChoice(project.id, project.path)

  async function save(start: boolean): Promise<void> {
    setBusy(start ? 'start' : 'save')
    setError(null)
    try {
      const isFilledIn = fields !== atFirst
      if (title !== task.title || description !== task.description || isFilledIn) {
        await window.shopfloor.tasks.update(project.path, task.id, { title, description, ...(isFilledIn ? { fields } : {}) })
      }
      if (start) {
        await window.shopfloor.runs.submit(task.id, pipeline.name)
        pipeline.remember()
      }
      onChanged()
      onClose()
    } catch (err) {
      setError(errorReason(err, start ? 'The task could not be started.' : 'The task could not be saved.'))
      setBusy(null)
    }
  }

  const disabled = busy != null || title.trim() === ''
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        title={task.title}
        description={project.name}
        footer={
          <>
            <div className="mr-auto"><PipelineSelect choice={pipeline} disabled={busy != null} /></div>
            <Button variant="outline" loading={busy === 'save'} disabled={disabled} onClick={() => void save(false)}>Save</Button>
            <Button loading={busy === 'start'} disabled={disabled} onClick={() => void save(true)}>{task.started ? 'Run again' : 'Start'}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Textarea label="Description" className="min-h-[140px]" value={description} onChange={(e) => setDescription(e.target.value)} />
          <FieldInputs fields={board.fields} values={fields} onChange={setFields} />
          <AttachedItems items={task.items} task={task} />
          {error != null && <p role="alert" className="text-sm text-error [overflow-wrap:anywhere]">{error}</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
