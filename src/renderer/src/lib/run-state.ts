import type { Run } from '@shared/ipc-types'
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
  // The same as TaskState: a run that changed nothing is for the person to look at.
  return run.noChanges ? { state: 'needs-you', label: 'No changes' } : { state: 'done', label: 'Done' }
}
