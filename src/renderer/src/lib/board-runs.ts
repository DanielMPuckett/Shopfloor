import * as React from 'react'
import { IPC_CHANNELS } from '@shared/ipc-types'
import type { Project } from '@shared/ipc-types'
import { dismissedRuns } from './dismissed-runs'
import { runState, type RunState } from './run-state'

export type RunColumn = 'running' | 'needs-you' | 'review' | 'done'

/** A task's latest run, placed in the board column its state puts it in. */
export interface BoardRun extends RunState {
  runId: string
  projectId: string
  projectName: string
  title: string
  column: RunColumn
  to: string
}

const POLL_INTERVAL_MS = 2000

export async function loadBoardRuns(project: Project): Promise<BoardRun[]> {
  const [tasks, pauses, merged] = await Promise.all([
    window.shopfloor.tasks.list(project.id),
    window.shopfloor.runs.getActivePauses(project.id, project.path),
    window.shopfloor.runs.listMerged(project.path)
  ])
  const paused = new Set(pauses.map((p) => p.runId))
  const mergedRuns = new Set(merged.map((m) => m.runId))
  const dismissed = dismissedRuns()
  const found = await Promise.all(
    tasks.map(async (task) => ({ task, run: await window.shopfloor.runs.get(task.id) }))
  )

  return found.flatMap(({ task, run }) => {
    if (run == null) return []
    const shown = runState(run, paused.has(run.id))
    const column: RunColumn = shown.state === 'failed' && dismissed.has(run.id)
      ? 'done'
      : shown.state === 'needs-you' || shown.state === 'failed'
        ? 'needs-you'
        : run.status === 'success'
          ? run.branchName != null && !mergedRuns.has(run.id) ? 'review' : 'done'
          : run.stopped ? 'done' : 'running'
    return [{
      ...shown,
      // "Done" under "In review" would read as merged.
      ...(column === 'review' ? { label: 'Ready to review' } : {}),
      runId: run.id,
      projectId: project.id,
      projectName: project.name,
      title: task.title,
      column,
      to: `/projects/${project.id}/tasks?taskId=${task.id}`
    }]
  })
}

/** The runs of these projects, read again as they move. */
export function useBoardRuns(projects: Project[]): BoardRun[] {
  const [runs, setRuns] = React.useState<BoardRun[]>([])

  React.useEffect(() => {
    let latest = 0
    const read = (): void => {
      const request = ++latest
      void Promise.allSettled(projects.map(loadBoardRuns)).then((results) => {
        if (request !== latest) return
        setRuns(results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])))
      })
    }
    read()
    const timer = setInterval(read, POLL_INTERVAL_MS)
    const stops = [IPC_CHANNELS.RUN_GATE_PENDING, IPC_CHANNELS.RUN_COMPLETED, IPC_CHANNELS.RUN_FAILED].map((channel) =>
      window.electron.ipcRenderer.on(channel, read)
    )
    return () => {
      latest++
      clearInterval(timer)
      for (const stop of stops) stop()
    }
  }, [projects])

  return runs
}
