import * as React from 'react'
import type { AttachedItem } from '@shared/ipc-types'
import { relativeTime } from '@renderer/lib/relative-time'
import { cn } from '@renderer/lib/utils'
import { ItemChip, ItemOriginLine } from './ItemChip'
import { itemTypeInfo } from './itemTypes'
import { SendItem } from '../tools/SendItem'

/** More than this would push the other cards off the board. */
const MAX_CHIPS = 3

/** What is attached to a task, in short: for its card. */
export function AttachedChips({ items = [] }: { items?: readonly AttachedItem[] }): React.JSX.Element | null {
  if (items.length === 0) return null
  // The newest say most about where the task is now
  const shown = items.slice(-MAX_CHIPS)
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-1">
      {shown.map((item) => (
        <ItemChip key={item.id} item={item} className="h-6 px-1.5" />
      ))}
      {items.length > shown.length && <span className="text-xs text-text-muted">and {items.length - shown.length} more</span>}
    </span>
  )
}

/** Everything attached to a task, with where each came from. */
export function AttachedItems({
  items = [],
  task,
  className
}: {
  items?: readonly AttachedItem[]
  task: { id: string; projectId: string }
  className?: string
}): React.JSX.Element | null {
  if (items.length === 0) return null
  return (
    <section aria-label="Attached" className={cn('max-h-48 shrink-0 overflow-y-auto', className)}>
      <h3 className="text-xs font-semibold text-text-muted">Attached</h3>
      <ul>
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1" title={itemTypeInfo(item.type).label}>
            <ItemChip item={item} />
            <ItemOriginLine origin={{ ...item.from, at: relativeTime(Date.parse(item.from.at)).toLowerCase() }} />
            <span className="ml-auto">
              <SendItem projectId={task.projectId} source={{ name: item.name, type: item.type, taskId: task.id, itemId: item.id }} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
