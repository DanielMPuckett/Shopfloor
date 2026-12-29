import type { Run, Task } from '@shared/ipc-types'
import type { WorkState } from '@components/ui/StateLabel'

export interface RunState {
  state: WorkState
  label: string
}

/**
 * What a run is doing, in the same words on every screen. A paused run keeps the
 * status 'running', so the caller says whether it is waiting for the person.
 */
export function runState(run: Pick<Run, 'status' | 'stopped' | 'noChanges'>, paused = false): RunState {
  if (run.status === 'queued') return { state: 'waiting', label: 'Queued' }
  if (run.status === 'pending') return { state: 'waiting', label: 'Waiting' }
  if (run.status === 'running') {
    return paused ? { state: 'needs-you', label: 'Needs you' } : { state: 'running', label: 'Running' }
  }
  // Stopping is the person's own choice, not a fault.
  if (run.stopped) return { state: 'waiting', label: 'Stopped' }
  if (run.status === 'failed') return { state: 'failed', label: 'Failed' }
  return { state: 'done', label: run.noChanges ? 'No changes' : 'Done' }
}

const TASK_STATES: Record<Task['status'], RunState> = {
  waiting: { state: 'waiting', label: 'Waiting' },
  running: { state: 'running', label: 'Running' },
  'needs-you': { state: 'needs-you', label: 'Needs you' },
  done: { state: 'done', label: 'Done' },
  stopped: { state: 'waiting', label: 'Stopped' },
  failed: { state: 'failed', label: 'Failed' }
}

/** The same, for a task, whose status follows its run. The run adds what the status leaves out. */
export function taskState(task: Pick<Task, 'status'>, run: Run | null | undefined): RunState {
  if (task.status === 'waiting' && run?.status === 'queued') return runState(run)
  if (task.status === 'done' && run?.noChanges === true) return runState(run)
  return TASK_STATES[task.status]
}
