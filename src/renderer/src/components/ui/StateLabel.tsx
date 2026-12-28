import * as React from 'react'
import { cn } from '@renderer/lib/utils'

/** The five states Shopfloor shows everywhere. Colour in the interface means one of these. */
export type WorkState = 'waiting' | 'running' | 'done' | 'needs-you' | 'failed'

/** `lamp` fills shapes; `text` is the version that stays readable at small sizes. */
export const WORK_STATE: Record<WorkState, { label: string; lamp: string; text: string }> = {
  waiting: { label: 'Waiting', lamp: 'var(--color-waiting)', text: 'var(--color-text-faint)' },
  running: { label: 'Running', lamp: 'var(--color-running)', text: 'var(--color-info)' },
  done: { label: 'Done', lamp: 'var(--color-done)', text: 'var(--color-success)' },
  'needs-you': { label: 'Needs you', lamp: 'var(--color-needs-you)', text: 'var(--color-warning)' },
  failed: { label: 'Failed', lamp: 'var(--color-failed)', text: 'var(--color-error)' }
}

export interface StateLabelProps {
  state: WorkState
  /** Replaces the state's own name, for example "Queued" or "2 running". */
  children?: React.ReactNode
  className?: string
}

/** A status lamp with its name beside it, so state never depends on colour alone. */
export function StateLabel({ state, children, className }: StateLabelProps): React.JSX.Element {
  const { label, lamp, text } = WORK_STATE[state]
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap font-medium', className)} style={{ color: text }}>
      <span
        aria-hidden="true"
        className={cn('inline-block size-2 shrink-0 rounded-full', state === 'running' && 'animate-lamp')}
        style={{ background: lamp }}
      />
      {children ?? label}
    </span>
  )
}
