import * as React from 'react'
import type { WaveStep } from '@shared/ipc-types'
import { plainOutput } from '@renderer/lib/plain-output'
import { useRunMessages } from '@renderer/lib/use-run-messages'

/** The end of what a command printed is what matters. The whole log is with the run. */
const SHOWN = 20_000

/** What the command of a finished step printed. */
export function StepOutput({ step, projectPath }: { step: WaveStep; projectPath: string }): React.JSX.Element | null {
  const finished = step.status === 'complete' || step.status === 'failed'
  const isCommand = ['run-shell', 'run-tests', 'custom'].includes(step.stepType)
  const messages = useRunMessages(step.runId, projectPath, finished && isCommand ? `${step.id} ${step.status}` : null)
  const text = plainOutput(messages.filter((m) => m.stepName === step.stepName && m.type.startsWith('shell-')).map((m) => m.content.replace(/\n?$/, '\n')).join('')).trimEnd()
  if (text === '') return null
  return (
    <details open className="mx-4 mt-2 text-sm">
      <summary className="cursor-pointer text-text-muted">Output</summary>
      <pre role="log" aria-label="Output" className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all bg-floor p-2 font-mono text-xs">{text.slice(-SHOWN)}</pre>
    </details>
  )
}
