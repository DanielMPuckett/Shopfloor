import * as React from 'react'
import { relativeTime } from '@renderer/lib/relative-time'
import type { TaskMove } from '@shared/board'
import type { Task } from '@shared/ipc-types'

/** Each move of a task from one stage to another, with what caused it. */
export function TaskHistory({ task: { id, projectId, stage } }: { task: Task }): React.JSX.Element | null {
  const [moves, setMoves] = React.useState<TaskMove[]>([])
  React.useEffect(() => {
    let isOver = false
    void window.shopfloor.board.movesOf(projectId, id).then((list) => { if (!isOver) setMoves(list) }, () => undefined)
    return () => {
      isOver = true
    }
  }, [projectId, id, stage])
  if (moves.length === 0) return null
  return (
    <section aria-label="Moves">
      <h3 className="text-xs font-semibold text-text-muted">Moves</h3>
      <ol className="mt-1 divide-y divide-border border-y border-border">
        {moves.map(({ at, from, to, cause }, i) => (
          <li key={i} className="py-1.5 text-sm">
            <p className="flex items-baseline gap-3">
              <span>From {from} to {to}</span>
              <span className="ml-auto shrink-0 text-xs text-text-muted">{relativeTime(at)}</span>
            </p>
            <p className="text-xs text-text-muted [overflow-wrap:anywhere]">{cause}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}
