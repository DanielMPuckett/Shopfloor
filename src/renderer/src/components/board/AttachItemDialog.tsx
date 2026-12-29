import * as React from 'react'
import type { Task } from '@shared/ipc-types'
import { ItemChip } from '@components/items/ItemChip'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Select } from '@components/ui/Select'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import type { SentItem } from '@renderer/lib/send-to'

const NEW_TASK = 'new'

/** Asks which task an item that was sent to the Board is for. */
export function AttachItemDialog({
  projectId,
  sent,
  tasks,
  onAttached,
  onClose
}: {
  projectId: string
  sent: SentItem
  tasks: Task[]
  onAttached: () => void
  onClose: () => void
}): React.JSX.Element {
  const [target, setTarget] = React.useState(NEW_TASK)
  const [busy, setBusy] = React.useState(false)
  // The task it is on already has it
  const others = tasks.filter((task) => !('itemId' in sent) || task.id !== sent.taskId)

  async function attach(): Promise<void> {
    setBusy(true)
    try {
      await window.shopfloor.tasks.attachItem({ projectId, what: sent, ...(target !== NEW_TASK ? { toTaskId: target } : {}) })
      toast.success(target === NEW_TASK ? `Added the task “${sent.name}”` : `Attached to “${others.find((t) => t.id === target)?.title ?? 'the task'}”`)
      onAttached()
      onClose()
    } catch (err) {
      toast.error('Could not attach it', { description: errorReason(err, 'Please try again.') })
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent size="sm" title="Attach to a task" footer={<Button size="sm" loading={busy} disabled={busy} onClick={() => void attach()}>Attach</Button>}>
        <div className="flex flex-col items-start gap-4">
          <ItemChip item={{ id: sent.name, name: sent.name, type: sent.type }} />
          <Select
            ariaLabel="Task"
            className="w-full"
            value={target}
            onValueChange={setTarget}
            options={[{ value: NEW_TASK, label: `New task “${sent.name}”` }, ...others.map((t) => ({ value: t.id, label: t.title }))]}
          />
        </div>
      </DialogContent>
    </Dialog>
  )
}
