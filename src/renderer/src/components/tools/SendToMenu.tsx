import * as React from 'react'
import { ArrowRight } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@components/ui/DropdownMenu'
import { itemTypeInfo } from '@components/items/itemTypes'
import type { WorkItem } from '@components/items/ItemChip'
import { toolsAccepting, type ToolInfo } from './toolInfo'

export interface SendToMenuProps {
  item: WorkItem
  /** Every tool that could receive something. The menu lists only those that accept this item's type. */
  tools: readonly ToolInfo[]
  onSend: (item: WorkItem, tool: ToolInfo) => void
  /** Leave out the tool the person is already in. */
  currentToolId?: string
  variant?: 'primary' | 'secondary' | 'ghost'
}

/** The one way to pass an item to another tool. */
export function SendToMenu({ item, tools, onSend, currentToolId, variant = 'secondary' }: SendToMenuProps): React.JSX.Element {
  const targets = toolsAccepting(item.type, tools).filter((t) => t.id !== currentToolId)
  const typeName = itemTypeInfo(item.type).label.toLowerCase()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={variant} size="sm" rightIcon={<ArrowRight size={14} />}>
          Send to
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {targets.length === 0 ? (
          <DropdownMenuItem disabled>No other tool accepts a {typeName} yet</DropdownMenuItem>
        ) : (
          targets.map((tool) => (
            <DropdownMenuItem key={tool.id} onSelect={() => onSend(item, tool)}>
              {tool.name}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
