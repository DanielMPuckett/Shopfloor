import * as React from 'react'
import type { AutomaticStart } from '@shared/ipc-types'
import { toast } from '@components/ui/Toast'
import { errorReason } from './error-reason'

const POLL_INTERVAL_MS = 3000

/** One pipeline's starts that are turned on, by entry point, and what a person can do with them. */
export function useAutomaticStarts(projectId: string, pipelineName: string): {
  starts: Map<string, AutomaticStart>
  setOn: (entryPointId: string, on: boolean) => void
  answer: (entryPointId: string, run: boolean) => void
} {
  const [all, setAll] = React.useState<AutomaticStart[]>([])

  const refresh = React.useCallback(async (): Promise<void> => {
    // An unreadable project shows its own message, and the next look tries again.
    await window.shopfloor.starts.list(projectId).then(setAll, () => undefined)
  }, [projectId])

  React.useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [refresh])

  function act(action: Promise<void>, failure: string): void {
    action
      .catch((err: unknown) => toast.error(failure, { description: errorReason(err, 'Try again.') }))
      .finally(() => void refresh())
  }

  return {
    starts: new Map(all.filter((s) => s.pipelineName === pipelineName).map((s) => [s.entryPointId, s])),
    setOn: (entryPointId, on) =>
      act(window.shopfloor.starts.setOn({ projectId, pipelineName, entryPointId }, on), 'Could not change this start'),
    answer: (entryPointId, run) =>
      act(window.shopfloor.starts.answer({ projectId, pipelineName, entryPointId }, run), 'Could not start the pipeline')
  }
}
