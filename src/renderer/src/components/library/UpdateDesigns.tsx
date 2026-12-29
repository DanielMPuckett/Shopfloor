import * as React from 'react'
import type { LibraryEntry, LibraryUse, UsesFound } from '@shared/library/kinds'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { errorReason } from '@renderer/lib/error-reason'
import { DiffLines } from './DiffLines'
import { computeLineDiff } from './lineDiff'

/** Shows what changed for each design that keeps an older copy. The person chooses which ones take the new one. */
export function UpdateDesigns({
  entry,
  found,
  projectId,
  nameOf,
  onUpdated,
  onClose
}: {
  entry: LibraryEntry
  found: UsesFound
  projectId?: string
  nameOf: (use: LibraryUse) => string
  onUpdated: () => void
  onClose: () => void
}): React.JSX.Element {
  const behind = found.uses.filter((use) => use.differs != null)
  const [chosen, setChosen] = React.useState<LibraryUse[]>([])
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function update(): Promise<void> {
    setSaving(true)
    try {
      await window.shopfloor.toolLibrary.updateDesigns(projectId, { kind: entry.kind, id: entry.id, place: entry.place }, found.text, chosen)
      onUpdated()
    } catch (err) {
      setError(errorReason(err, 'The designs could not be updated.'))
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        size="lg"
        title={`Use the new ${entry.name}?`}
        description="A design that you don't choose keeps the version it has."
        footer={
          <Button loading={saving} disabled={saving || chosen.length === 0} onClick={() => void update()}>
            {chosen.length === 0 ? 'Update designs' : `Update ${chosen.length} ${chosen.length === 1 ? 'design' : 'designs'}`}
          </Button>
        }
      >
        <ul className="flex flex-col gap-5">
          {behind.map((use) => (
            <li key={`${use.project} ${use.file}`} className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={chosen.includes(use)}
                  onChange={() => setChosen(chosen.includes(use) ? chosen.filter((u) => u !== use) : [...chosen, use])}
                />
                {nameOf(use)}
              </label>
              <DiffLines lines={computeLineDiff(use.differs ?? '', found.text)} />
            </li>
          ))}
        </ul>
        {error != null && <p role="alert" className="mt-3 text-sm text-error">{error}</p>}
      </DialogContent>
    </Dialog>
  )
}
