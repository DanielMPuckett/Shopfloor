import * as React from 'react'
import { ArrowRight } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@components/ui/DropdownMenu'
import type { WorkItem } from '@components/items/ItemChip'
import { ToolPicker } from './ToolPicker'
import { SHARED_TYPE, toolsAccepting, type ToolInfo } from './toolInfo'

/** With more tools than this, the menu shows the likely ones and a way to search the rest. */
const SHORT_LIST = 6

export interface SendToMenuProps {
  item: WorkItem
  /** Every tool. The menu lists the ones that open this item; the search reaches all of them. */
  tools: readonly ToolInfo[]
  /** When the tool can't open the item itself (`opensItem`), send it a task with the item attached. */
  onSend: (item: WorkItem, tool: ToolInfo) => void
  /** Leave out the tool the person is already in. */
  currentToolId?: string
  variant?: 'primary' | 'secondary' | 'ghost'
  /** Names the item, where a page has more than one of these. */
  label?: string
}

/** The one way to pass an item to another tool. */
export function SendToMenu({ item, tools, onSend, currentToolId, variant = 'secondary', label }: SendToMenuProps): React.JSX.Element {
  const [picking, setPicking] = React.useState(false)
  const wantsSearch = React.useRef(false)
  const targets = toolsAccepting(item.type, tools).filter((t) => t.id !== currentToolId)
  const next = tools.find((t) => t.id === currentToolId)?.worksWith ?? []
  const likely = [...next.flatMap((id) => targets.filter((t) => t.id === id)), ...targets.filter((t) => !next.includes(t.id))]
  const shown = targets.length > SHORT_LIST ? likely.slice(0, SHORT_LIST) : targets
  const all = tools.filter((t) => t.id !== currentToolId)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant={variant} size="sm" aria-label={label} rightIcon={<ArrowRight size={14} />}>
            Send to
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={() => {
            // The search opens once the menu has given the focus back to its button, and returns it there
            if (!wantsSearch.current) return
            wantsSearch.current = false
            setPicking(true)
          }}
        >
          {all.length === 0 && <DropdownMenuItem disabled>There is no other tool yet</DropdownMenuItem>}
          {shown.map((tool) => (
            <DropdownMenuItem key={tool.id} onSelect={() => onSend(item, tool)}>
              {tool.name}
            </DropdownMenuItem>
          ))}
          {all.length > shown.length && (
            <DropdownMenuItem className={shown.length > 0 ? 'border-t border-border font-semibold' : 'font-semibold'} onSelect={() => { wantsSearch.current = true }}>
              Search all {all.length} tools
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ToolPicker
        open={picking}
        onOpenChange={setPicking}
        title={`Send “${item.name}” to`}
        tools={all}
        suggestedIds={(item.type === SHARED_TYPE ? shown : targets).map((t) => t.id)}
        suggestedHeading={item.type === SHARED_TYPE ? undefined : 'Opens this item'}
        restHeading={item.type === SHARED_TYPE ? undefined : 'Every other tool, sent as a task'}
        onPick={(tool) => onSend(item, tool)}
      />
    </>
  )
}
