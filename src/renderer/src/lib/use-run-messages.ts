import * as React from 'react'
import type { AgentMessage } from '@shared/ipc-types'

/** What the steps of a run printed. Asks again when `state` changes, and not at all while that is null. */
export function useRunMessages(runId: string | undefined, projectPath: string, state: string | null): AgentMessage[] {
  const [messages, setMessages] = React.useState<AgentMessage[]>([])
  React.useEffect(() => {
    setMessages([])
    if (runId == null || state == null) return
    let left = false
    window.shopfloor.runs.getMessages(runId, projectPath).then(
      (found) => {
        if (!left) setMessages(found)
      },
      () => undefined
    )
    return () => {
      left = true
    }
  }, [runId, projectPath, state])
  return messages
}
