import * as React from 'react'
import { cn } from '@renderer/lib/utils'
import type { DiffLine } from './lineDiff'

const LOOK: Record<DiffLine['type'], { sign: string; className: string; label: string | null }> = {
  add: { sign: '+', className: 'text-success', label: 'Added: ' },
  remove: { sign: '-', className: 'text-error line-through', label: 'Removed: ' },
  same: { sign: ' ', className: 'text-text-muted', label: null }
}

/** The changes between two texts, line by line. */
export function DiffLines({ lines }: { lines: DiffLine[] }): React.JSX.Element {
  return (
    <div aria-label="Changes" role="group" className="max-h-96 overflow-auto whitespace-pre-wrap bg-floor p-3 font-mono text-xs leading-relaxed">
      {lines.map(({ type, text }, i) => {
        const { sign, className, label } = LOOK[type]
        return (
          <div key={i} className="flex gap-2">
            <span aria-hidden="true" className="select-none text-text-muted">{sign}</span>
            {label != null && <span className="sr-only">{label}</span>}
            <span className={cn('min-w-0 break-words', className)}>{text}</span>
          </div>
        )
      })}
    </div>
  )
}
