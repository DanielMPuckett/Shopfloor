import * as React from 'react'
import { Check } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { StateLabel, type WorkState } from '@components/ui/StateLabel'
import { ItemChip, ItemOriginLine, type WorkItem } from '@components/items/ItemChip'
import { ResultBar } from '@components/tools/ResultBar'
import { SendToMenu } from '@components/tools/SendToMenu'
import { ToolFrame } from '@components/tools/ToolFrame'
import type { ToolInfo } from '@components/tools/toolInfo'
import { TASK, TOOLS } from './data'

export type Column = 'Backlog' | 'Running' | 'Needs you' | 'In review' | 'Done'

const COLUMNS: Column[] = ['Backlog', 'Running', 'Needs you', 'In review', 'Done']

export interface BoardTask {
  id: string
  name: string
  column: Column
  attached: WorkItem[]
  doneWhen?: string
}

const COLUMN_STATE: Record<Column, WorkState> = {
  Backlog: 'waiting',
  Running: 'running',
  'Needs you': 'needs-you',
  'In review': 'needs-you',
  Done: 'done'
}

/** Tasks that were already on the board before the prototype's story starts. */
export const OTHER_TASKS: BoardTask[] = [
  { id: '209', name: 'Add a low-battery warning', column: 'Backlog', attached: [] },
  { id: '211', name: 'Show readings on the dashboard', column: 'Running', attached: [] },
  { id: '205', name: 'Log readings every minute', column: 'Done', attached: [] }
]

export interface WorkBoardProps {
  tasks: BoardTask[]
  selectedId: string | null
  onSelect: (id: string) => void
  onSend: (item: WorkItem, tool: ToolInfo) => void
  onOpenTool: (tool: string) => void
  onApprove: () => void
}

export function WorkBoard({ tasks, selectedId, onSelect, onSend, onOpenTool, onApprove }: WorkBoardProps): React.JSX.Element {
  const selected = tasks.find((t) => t.id === selectedId) ?? null
  const needsYou = tasks.filter((t) => t.column === 'Needs you' || t.column === 'In review')

  return (
    <ToolFrame
      name="Work board"
      result={
        needsYou.length > 0 ? (
          <ResultBar state="needs-you" reason={`${needsYou[0].name} is ${needsYou[0].column === 'In review' ? 'ready for your review' : 'waiting for you'}.`}>
            {selected?.id !== needsYou[0].id && <Button size="sm" onClick={() => onSelect(needsYou[0].id)}>Open</Button>}
          </ResultBar>
        ) : undefined
      }
      detailsLabel="Task details"
      details={
        selected == null ? (
          <p className="p-4 text-sm text-text-muted">Pick a task to see its details.</p>
        ) : (
          <div className="p-4">
            <div className="text-xs text-text-muted">Task {selected.id}</div>
            <h2 className="mt-0.5 text-lg font-semibold">{selected.name}</h2>
            <StateLabel state={COLUMN_STATE[selected.column]} className="mt-1 text-sm">{selected.column}</StateLabel>
            {selected.doneWhen != null && (
              <>
                <h3 className="mt-5 text-sm text-text-muted">Done when</h3>
                <p className="text-sm">{selected.doneWhen}</p>
              </>
            )}
            {selected.attached.length > 0 && (
              <>
                <h3 className="mt-5 text-sm text-text-muted">Attached</h3>
                <ul className="mt-1.5 flex flex-col gap-3">
                  {selected.attached.map((item) => (
                    <li key={item.id} className="flex min-w-0 flex-col items-start gap-1">
                      <ItemChip item={item} onOpen={() => item.origin != null && onOpenTool(item.origin.tool)} />
                      {item.origin != null && <ItemOriginLine origin={item.origin} onOpenTool={onOpenTool} />}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="mt-6 flex gap-2">
              {selected.column === 'In review' && <Button size="sm" leftIcon={<Check size={14} />} onClick={onApprove}>Approve</Button>}
              {/* The other tasks are only there to fill the board */}
              {selected.name === TASK.name && selected.column !== 'Done' && (
                <SendToMenu
                  item={TASK}
                  tools={TOOLS}
                  currentToolId="board"
                  onSend={onSend}
                  variant={selected.column === 'Needs you' ? 'primary' : 'secondary'}
                />
              )}
            </div>
          </div>
        )
      }
    >
      <div className="grid h-full min-w-[760px] grid-cols-5">
        {COLUMNS.map((column) => {
          const inColumn = tasks.filter((t) => t.column === column)
          return (
            <section key={column} aria-label={column} className="border-l border-border first:border-l-0">
              <h2 className="flex items-baseline justify-between px-4 py-3 text-sm font-semibold">
                {column}
                <span className="font-normal text-text-muted">{inColumn.length}</span>
              </h2>
              <ul>
                {inColumn.map((task) => (
                  <li key={task.id}>
                    <button
                      type="button"
                      aria-current={task.id === selectedId ? 'true' : undefined}
                      onClick={() => onSelect(task.id)}
                      className="block w-full border-t border-border px-4 py-3 text-left -outline-offset-2 hover:bg-accent-subtle aria-[current]:bg-accent-subtle"
                    >
                      <span className="block text-sm font-semibold">{task.name}</span>
                      <span className="mt-1 flex items-center justify-between text-xs text-text-muted">
                        {task.id}
                        <StateLabel state={COLUMN_STATE[column]}>
                          {task.attached.length > 0 ? `${task.attached.length} attached` : ''}
                        </StateLabel>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </ToolFrame>
  )
}
