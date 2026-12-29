import * as React from 'react'
import type { GraphNode, PipelineStep } from '@shared/pipeline-types'
import type { StepPlacement } from '@shared/pipeline-graph'
import { Dialog, DialogContent } from '../ui/Dialog'
import { Input } from '../ui/Input'
import { STEP_KINDS } from './stepKinds'

interface StepTypePickerProps {
  open: boolean
  /** The step the new one goes next to. Left out for the first step. */
  anchor?: GraphNode
  onClose: () => void
  onSelect: (step: PipelineStep, placement?: StepPlacement) => void
}

export function StepTypePicker({ open, anchor, onClose, onSelect }: StepTypePickerProps): React.JSX.Element {
  const [query, setQuery] = React.useState('')
  const [where, setWhere] = React.useState<StepPlacement['where']>('after')

  React.useEffect(() => {
    if (!open) return
    setQuery('')
    setWhere('after')
  }, [open])

  const words = query.toLowerCase()
  const kinds = STEP_KINDS.filter((k) => `${k.label} ${k.description}`.toLowerCase().includes(words))

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogContent size="sm" title="Add step">
        <div className="flex flex-col gap-3">
          {anchor != null && (
            <fieldset className="flex flex-col gap-1 text-sm">
              <legend className="sr-only">Where to add it</legend>
              {(['after', 'beside'] as const).map((option) => (
                <label key={option} className="flex items-center gap-2">
                  <input type="radio" name="placement" checked={where === option} onChange={() => setWhere(option)} />
                  {option === 'after' ? `After “${anchor.name}”` : `At the same time as “${anchor.name}”`}
                </label>
              ))}
            </fieldset>
          )}
          <Input
            autoFocus
            type="search"
            value={query}
            aria-label="Search kinds of step"
            placeholder="Search"
            onChange={(e) => setQuery(e.target.value)}
            onClear={() => setQuery('')}
          />
          <ul className="flex flex-col">
            {kinds.map(({ type, label, description, icon: Icon, initial }) => (
              <li key={type}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-accent-subtle"
                  onClick={() => {
                    onSelect(initial, anchor != null ? { where, nodeId: anchor.id } : undefined)
                    onClose()
                  }}
                >
                  <Icon size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
                  <span>
                    <span className="block text-sm font-medium">{label}</span>
                    <span className="block text-xs text-text-muted">{description}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {kinds.length === 0 && <p className="text-sm text-text-muted">No kind of step matches.</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
