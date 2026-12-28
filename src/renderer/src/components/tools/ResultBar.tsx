import * as React from 'react'
import { StateLabel, type WorkState } from '@components/ui/StateLabel'

export interface ResultBarProps {
  state: WorkState
  /** The measured reason in one sentence, for example "Restarted 4 times in 12 s". */
  reason: React.ReactNode
  /** What the person can do about it. */
  children?: React.ReactNode
}

/** What a tool's last check found. Always sits directly under the tool's header. */
export function ResultBar({ state, reason, children }: ResultBarProps): React.JSX.Element {
  return (
    <div role="status" className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-b border-border bg-bg px-5 py-1.5 text-sm">
      <StateLabel state={state} className="font-semibold" />
      <span className="min-w-0 flex-1">{reason}</span>
      {children != null && <span className="flex items-center gap-2">{children}</span>}
    </div>
  )
}
