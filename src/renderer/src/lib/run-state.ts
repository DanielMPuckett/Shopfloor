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

/** The same, for a task whose run may not have been read yet. */
export function taskState(task: Pick<Task, 'status'>, run: Run | null | undefined, paused = false): RunState {
  return runState(run ?? { status: task.status, stopped: false, noChanges: false }, paused)
}
