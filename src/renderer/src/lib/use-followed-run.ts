import * as React from 'react'
import { dismissRun, dismissedRuns } from './dismissed-runs'
import { IPC_CHANNELS } from '@shared/ipc-types'
import type { RunPause, RunWithTitle, WaveStep } from '@shared/ipc-types'

export interface FollowedRun {
  run: RunWithTitle
  /** Each step's last try, by step name. */
  steps: Map<string, WaveStep>
  pauses: RunPause[]
}

const RUN_EVENTS = [
  IPC_CHANNELS.RUN_STEP_STARTED,
  IPC_CHANNELS.RUN_STEP_COMPLETED,
  IPC_CHANNELS.RUN_GATE_PENDING,
  IPC_CHANNELS.RUN_COMPLETED,
  IPC_CHANNELS.RUN_FAILED
]

export const isGoing = (run: RunWithTitle): boolean => ['queued', 'pending', 'running'].includes(run.status)

/**
 * The run to show on a pipeline's flowchart: the one that is going, or the one
 * opened with `openedRunId`. A run that ends stays until it is closed.
 */
export function useFollowedRun(
  projectId: string,
  projectPath: string,
  pipelineName: string,
  openedRunId?: string
): { followed: FollowedRun | null; refresh: () => void; close: () => void } {
  const [followed, setFollowed] = React.useState<FollowedRun | null>(null)
  const shown = React.useRef<string | undefined>(openedRunId)
  const closed = React.useRef(new Set<string>())
  const latestRequest = React.useRef(0)

  const refresh = React.useCallback(() => {
    // Everything is read again on each event. Only the newest answer counts.
    const request = ++latestRequest.current
    void (async () => {
      const { runs, waves } = window.shopfloor
      let run = await runs.getLatest(projectId, projectPath, pipelineName)
      if (shown.current != null && run?.id !== shown.current && (run == null || !isGoing(run))) {
        run = (await runs.getLatest(projectId, projectPath, pipelineName, shown.current)) ?? run
      }
      // A failure stays on the flowchart until it is closed, even if it ended before the page was open.
      const failed = run?.status === 'failed' && !run.stopped
      const show = run != null && !closed.current.has(run.id) && !(failed && dismissedRuns().has(run.id) && run.id !== shown.current) && (isGoing(run) || failed || run.id === shown.current)
      if (run == null || !show) {
        if (request === latestRequest.current) setFollowed(null)
        return
      }
      const [steps, pauses] = await Promise.all([waves.getSteps(run.id, projectPath), runs.getActivePauses(projectId, projectPath)])
      if (request !== latestRequest.current) return
      shown.current = run.id
      const { id } = run
      setFollowed({ run, steps: new Map(steps.map((s) => [s.stepName, s])), pauses: pauses.filter((p) => p.runId === id) })
    })().catch(() => {
      // The flowchart still works without the run. The next event tries again.
    })
  }, [projectId, projectPath, pipelineName])

  React.useEffect(() => {
    shown.current = openedRunId
    setFollowed(null)
    refresh()
    const ipc = window.electron.ipcRenderer
    const stops = RUN_EVENTS.map((channel) => ipc.on(channel, refresh))
    const requests = latestRequest
    return () => {
      requests.current++
      for (const stop of stops) stop()
    }
  }, [refresh, openedRunId])

  const close = (): void => {
    if (followed != null) {
      closed.current.add(followed.run.id)
      if (followed.run.status === 'failed') dismissRun(followed.run.id)
    }
    shown.current = undefined
    setFollowed(null)
  }
  return { followed, refresh, close }
}
