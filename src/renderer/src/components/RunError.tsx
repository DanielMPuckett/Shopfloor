import * as React from 'react'
import { explainRunError } from '@renderer/lib/explain-run-error'
import { cn } from '@renderer/lib/utils'

interface RunErrorProps extends React.HTMLAttributes<HTMLDivElement> {
  error: string
  /** A stop the person asked for, which is not a fault. */
  stopped?: boolean
}

export function RunError({ error, stopped = false, className, ...props }: RunErrorProps): React.JSX.Element {
  const { summary, detail } = explainRunError(error)
  return (
    <div
      role={stopped ? 'status' : 'alert'}
      className={cn('text-xs [overflow-wrap:anywhere]', stopped ? 'text-text-muted' : 'text-error', className)}
      {...props}
    >
      <p>{summary}</p>
      {detail != null && (
        <details className="mt-1 text-text-muted">
          <summary>Full error</summary>
          <p className="mt-1 font-mono">{detail}</p>
        </details>
      )}
    </div>
  )
}
