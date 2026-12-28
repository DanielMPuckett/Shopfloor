import * as React from 'react'
import { ArrowRight } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@components/ui/DropdownMenu'
import { itemTypeInfo } from '@components/items/itemTypes'
import type { WorkItem } from '@components/items/ItemChip'
import { ToolPicker } from './ToolPicker'
import { toolsAccepting, type ToolInfo } from './toolInfo'

/** With more tools than this, the menu shows the likely ones and a way to search the rest. */
const SHORT_LIST = 6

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
  const [picking, setPicking] = React.useState(false)
  const targets = toolsAccepting(item.type, tools).filter((t) => t.id !== currentToolId)
  const next = tools.find((t) => t.id === currentToolId)?.worksWith ?? []
  const likely = [...targets.filter((t) => next.includes(t.id)), ...targets.filter((t) => !next.includes(t.id))]
  const shown = targets.length > SHORT_LIST ? likely.slice(0, SHORT_LIST) : targets
  const typeName = itemTypeInfo(item.type).label.toLowerCase()

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant={variant} size="sm" rightIcon={<ArrowRight size={14} />}>
            Send to
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {targets.length === 0 && <DropdownMenuItem disabled>No other tool accepts a {typeName} yet</DropdownMenuItem>}
          {shown.map((tool) => (
            <DropdownMenuItem key={tool.id} onSelect={() => onSend(item, tool)}>
              {tool.name}
            </DropdownMenuItem>
          ))}
          {targets.length > shown.length && (
            <DropdownMenuItem className="border-t border-border font-semibold" onSelect={() => setPicking(true)}>
              Search all {targets.length} tools
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ToolPicker
        open={picking}
        onOpenChange={setPicking}
        title={`Send “${item.name}” to`}
        tools={targets}
        suggestedIds={shown.map((t) => t.id)}
        onPick={(tool) => onSend(item, tool)}
      />
    </>
  )
}
