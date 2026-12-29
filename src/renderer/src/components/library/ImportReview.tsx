import * as React from 'react'
import type { ConfigImportDraft } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { KIND_LABEL } from './LibraryItemEditor'

const keyOf = (draft: { kind: string; name: string }): string => `${draft.kind}:${draft.name}`

export interface ImportReviewProps {
  drafts: ConfigImportDraft[]
  /** With what is left to review, which is nothing when all went in. */
  onImported: (left: ConfigImportDraft[]) => void
  onCancel: () => void
}

/** What was found in a folder. Only what the person picks goes into the library. */
export function ImportReview({ drafts, onImported, onCancel }: ImportReviewProps): React.JSX.Element {
  const [picked, setPicked] = React.useState(() => new Set(drafts.filter((d) => !d.skipped)))
  const [failed, setFailed] = React.useState<Record<string, string | undefined>>({})
  const [saving, setSaving] = React.useState(false)

  async function add(): Promise<void> {
    setSaving(true)
    try {
      const result = await window.shopfloor.library.commitImport([...picked].map(({ kind, name, content }) => ({ kind, name, content })))
      const added = new Set(result.committed.map(keyOf))
      if (added.size > 0) toast.success(`Added ${added.size} to the library`)
      setFailed(Object.fromEntries(result.failed.map((f) => [keyOf(f), f.reason])))
      const left = drafts.filter((d) => !added.has(keyOf(d)))
      onImported(result.failed.length === 0 ? [] : left)
    } catch (err) {
      toast.error(errorReason(err, 'The import failed.'))
    }
    setSaving(false)
  }

  return (
    <div className="flex h-full flex-col">
      <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto px-6">
        {drafts.map((draft) => {
          const problem = draft.skipped ? draft.skipReason : failed[keyOf(draft)]
          return (
            <li key={`${draft.kind}:${draft.sourcePath}`} className="py-3 text-sm">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1"
                  disabled={draft.skipped}
                  checked={picked.has(draft)}
                  onChange={() => {
                    const next = new Set(picked)
                    if (!next.delete(draft)) next.add(draft)
                    setPicked(next)
                  }}
                />
                <span className="min-w-0">
                  <span className="font-medium text-text">{draft.name}</span>
                  <span className="ml-2 text-text-muted">{KIND_LABEL[draft.kind]}</span>
                  <span className="block truncate text-text-muted">{draft.sourcePath}</span>
                  {problem != null && <span className="block text-error">{problem}</span>}
                </span>
              </label>
            </li>
          )
        })}
      </ul>
      <footer className="flex gap-2 border-t border-border px-6 py-3">
        <Button size="sm" loading={saving} disabled={saving || picked.size === 0} onClick={() => void add()}>Add {picked.size} to library</Button>
        <Button size="sm" variant="ghost" disabled={saving} onClick={onCancel}>Cancel</Button>
      </footer>
    </div>
  )
}
