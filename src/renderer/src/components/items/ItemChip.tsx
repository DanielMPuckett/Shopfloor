import * as React from 'react'
import { cn } from '@renderer/lib/utils'
import { WORK_STATE, type WorkState } from '@components/ui/StateLabel'
import { itemTypeInfo } from './itemTypes'

/** Who or what made an item, so it can always be traced back. */
export interface ItemOrigin {
  /** The tool it came from, for example "Packet analyzer". */
  tool: string
  /** The person, agent or run that made it, for example "You" or "Run 42". */
  madeBy: string
  /** When, already worded for people, for example "5 min ago". */
  at: string
}

/** Anything one tool can hand to another. */
export interface WorkItem {
  id: string
  /** One of the names in itemTypes.ts, or a name the developer made up. */
  type: string
  name: string
  state?: WorkState
  origin?: ItemOrigin
}

export interface ItemChipProps {
  item: WorkItem
  /** Makes the chip a button that opens the item. */
  onOpen?: (item: WorkItem) => void
  className?: string
}

/** One item, looking the same in every tool: type icon, name and state. */
export function ItemChip({ item, onOpen, className }: ItemChipProps): React.JSX.Element {
  const { icon: Icon, label } = itemTypeInfo(item.type)
  const state = item.state != null ? WORK_STATE[item.state] : null
  const content = (
    <>
      <Icon size={15} aria-hidden="true" className="shrink-0 text-text-muted" />
      <span className="sr-only">{label}: </span>
      <span className="truncate">{item.name}</span>
      {state != null && (
        <>
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: state.lamp }} />
          <span className="sr-only">, {state.label}</span>
        </>
      )}
    </>
  )
  const look = cn(
    'inline-flex h-8 max-w-full items-center gap-2 rounded-md bg-node px-2.5 text-xs font-semibold text-text',
    className
  )
  const title = `${label}${state != null ? `, ${state.label.toLowerCase()}` : ''}`

  if (onOpen == null) {
    return (
      <span className={look} title={title}>
        {content}
      </span>
    )
  }
  return (
    <button type="button" className={cn(look, 'transition-colors hover:bg-border')} title={title} onClick={() => onOpen(item)}>
      {content}
    </button>
  )
}

export interface ItemOriginLineProps {
  origin: ItemOrigin
  /** Makes the tool's name a link back to where the item was made. */
  onOpenTool?: (tool: string) => void
}

/** "From Packet analyzer, by you, 5 min ago", with a way back to the tool. */
export function ItemOriginLine({ origin, onOpenTool }: ItemOriginLineProps): React.JSX.Element {
  return (
    <span className="text-xs text-text-muted">
      From{' '}
      {onOpenTool != null ? (
        <button
          type="button"
          className="font-semibold text-text underline decoration-border decoration-2 underline-offset-4 hover:decoration-running"
          onClick={() => onOpenTool(origin.tool)}
        >
          {origin.tool}
        </button>
      ) : (
        origin.tool
      )}
      , by {origin.madeBy}, {origin.at}
    </span>
  )
}
