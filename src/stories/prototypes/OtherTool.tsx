import * as React from 'react'
import { Button } from '@components/ui/Button'
import { ItemChip, ItemOriginLine, type WorkItem } from '@components/items/ItemChip'
import { itemTypeInfo } from '@components/items/itemTypes'
import { SendToMenu } from '@components/tools/SendToMenu'
import { ToolFrame } from '@components/tools/ToolFrame'
import type { ToolInfo } from '@components/tools/toolInfo'
import { TOOLS } from './data'

export interface OtherToolProps {
  tool: ToolInfo
  /** The item that was sent here. */
  received: WorkItem
  /** What the task carries, when the item is a task. */
  attached: WorkItem[]
  onSend: (item: WorkItem, tool: ToolInfo) => void
  onBack: () => void
}

/** Stands in for a tool that is not drawn yet, to show what would arrive there. */
export function OtherTool({ tool, received, attached, onSend, onBack }: OtherToolProps): React.JSX.Element {
  const items = received.type === 'task' ? attached : [received]
  const opens = items.filter((i) => tool.accepts.includes(i.type) || tool.accepts.includes('any'))
  const keeps = items.filter((i) => !opens.includes(i))
  const list = (heading: string, found: WorkItem[]): React.JSX.Element | null =>
    found.length === 0 ? null : (
      <section className="mt-6">
        <h2 className="text-sm text-text-muted">{heading}</h2>
        <ul className="mt-2 flex flex-col gap-3">
          {found.map((item) => (
            <li key={item.id} className="flex flex-col items-start gap-1">
              <ItemChip item={item} />
              {item.origin != null && <ItemOriginLine origin={item.origin} />}
            </li>
          ))}
        </ul>
      </section>
    )

  return (
    <ToolFrame
      name={tool.name}
      workingOn={received.type === 'task' ? received : undefined}
      actions={
        <>
          <Button variant="ghost" size="sm" onClick={onBack}>Back</Button>
          <SendToMenu item={received} tools={TOOLS} currentToolId={tool.id} onSend={onSend} variant="primary" />
        </>
      }
    >
      <div className="max-w-2xl p-5">
        <p className="text-base">{tool.summary}</p>
        <p className="mt-1 text-sm text-text-muted">This prototype does not draw this tool yet. It shows what the tool was sent.</p>
        {list('Opens here', opens)}
        {list('Stays attached to the task', keeps)}
        <section className="mt-6">
          <h2 className="text-sm text-text-muted">What it can add to the task</h2>
          <p className="mt-1 text-sm">{(tool.produces ?? []).map((t) => itemTypeInfo(t).label).join(', ')}</p>
        </section>
      </div>
    </ToolFrame>
  )
}
