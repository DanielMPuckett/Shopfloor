import * as React from 'react'
import { entryProblem, LIBRARY_KINDS, type LibraryKindId, type OwnPlace } from '@shared/library/kinds'
import { ResultBar } from '@components/tools/ResultBar'
import { ToolFrame } from '@components/tools/ToolFrame'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import { Select } from '@components/ui/Select'
import { useHistory } from '@renderer/lib/use-history'
import { errorReason } from '@renderer/lib/error-reason'
import { entryView } from './entryViews'

export const PLACE_LABEL = { project: 'This project', user: 'All my projects', 'built-in': 'Built in' } as const

export interface EntryEditorProps {
  kind: LibraryKindId
  /** What is changed, or nothing for a new one. */
  entry?: { name: string; value: unknown; place: OwnPlace }
  /** Where a new one can go. */
  places: OwnPlace[]
  onSave: (entry: { name: string; value: unknown; place: OwnPlace }) => Promise<void>
  onClose: () => void
}

/** Makes or changes one entry, with a live view of it. It takes the place of the whole tool. */
export function EntryEditor({ kind: kindId, entry, places, onSave, onClose }: EntryEditorProps): React.JSX.Element {
  const kind = LIBRARY_KINDS[kindId]
  const [start] = React.useState<{ name: string; value: unknown; place: OwnPlace }>(() => entry ?? { name: '', value: kind.empty(), place: places[0] })
  const history = useHistory(start)
  const { now } = history
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [leaving, setLeaving] = React.useState(false)
  const problem = error ?? entryProblem(kindId, now)
  const { Preview, Fields, Editor } = entryView(kindId)

  function change(patch: Partial<typeof now>, key?: string): void {
    setError(null)
    history.change({ ...now, ...patch }, key)
  }

  async function save(): Promise<void> {
    setSaving(true)
    try {
      await onSave(now)
    } catch (err) {
      setError(errorReason(err, 'It could not be saved.'))
      setSaving(false)
    }
  }

  return (
    <>
      <ToolFrame
        name={entry != null ? `Edit ${kind.name}` : `New ${kind.name}`}
        canvas
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={() => (now !== start ? setLeaving(true) : onClose())}>Cancel</Button>
            <Button size="sm" loading={saving} disabled={problem != null || saving || now === start} onClick={() => void save()}>Save {kind.name}</Button>
          </>
        }
        result={<ResultBar state={problem != null ? 'needs-you' : 'waiting'} reason={problem ?? (now === start ? 'Nothing changed yet.' : 'Not saved yet.')} />}
        detailsLabel="Details"
        details={
          <form className="flex flex-col gap-4 p-4" onSubmit={(e) => e.preventDefault()}>
            <Input label="Name" autoFocus value={now.name} onChange={(e) => change({ name: e.target.value }, 'name')} />
            {entry == null && places.length > 1 && (
              <Select label="Save in" value={now.place} onValueChange={(place) => change({ place: place as OwnPlace })} options={places.map((value) => ({ value, label: PLACE_LABEL[value] }))} />
            )}
            <Fields value={now.value} onChange={(value, key) => change({ value }, key)} />
          </form>
        }
      >
        {Editor != null ? (
          <Editor name={now.name} value={now.value} onChange={(value, key) => change({ value }, key)} undo={history.undo} redo={history.redo} canUndo={history.canUndo} canRedo={history.canRedo} />
        ) : (
          <Preview name={now.name} value={now.value} />
        )}
      </ToolFrame>
      {leaving && (
        <Dialog open onOpenChange={() => setLeaving(false)}>
          <DialogContent size="sm" title="Leave without saving?" footer={<Button variant="destructive" onClick={onClose}>Discard changes</Button>}>
            <p className="text-sm text-text-muted">What you changed is not saved.</p>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
