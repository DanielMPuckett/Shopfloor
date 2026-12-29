import * as React from 'react'
import type { Task } from '@shared/ipc-types'
import { StateLabel, type WorkState } from '@components/ui/StateLabel'

const STATES: Record<Task['status'], { state: WorkState; label?: string }> = {
  waiting: { state: 'waiting' },
  running: { state: 'running' },
  'needs-you': { state: 'needs-you' },
  done: { state: 'done' },
  stopped: { state: 'waiting', label: 'Stopped' },
  failed: { state: 'failed' }
}

/** How a task's latest run went. */
export function TaskState({ task, className }: { task: Task; className?: string }): React.JSX.Element {
  const { state, label } = task.noChanges ? { state: 'needs-you' as const, label: 'No changes' } : STATES[task.status]
  return <StateLabel state={state} className={className}>{label}</StateLabel>
}
