import * as React from 'react'
import { useDraggable } from '@dnd-kit/core'
import { MoreHorizontal } from 'lucide-react'
import { fieldText, runStage, type BoardSetup } from '@shared/board'
import type { Project, Task } from '@shared/ipc-types'
import { AttachedChips } from '@components/items/AttachedItems'
import { TaskState } from '@components/TaskState'
import { Button } from '@components/ui/Button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@components/ui/DropdownMenu'
import { isUnfinished } from '@renderer/lib/task-status'
import { StateLabel } from '@components/ui/StateLabel'
import { cn } from '@renderer/lib/utils'

export interface BoardTask {
  task: Task
  project: Project
  board: BoardSetup
  /** The titles of the unfinished tasks that it waits for. */
  waitsFor?: readonly string[]
}

/** What a card says about a task without opening it: its type, labels and dates. */
const shortFields = ({ task, board }: BoardTask): string[] =>
  board.fields.flatMap(({ id, name, kind }) => {
    const value = task.fields?.[id]
    return value == null || kind === 'text' ? [] : [kind === 'number' || kind === 'date' ? `${name} ${value.toString()}` : fieldText(value)]
  })

export interface TaskCardActions {
  onOpen: (item: BoardTask) => void
  /** Its text, fields and everything that belongs to it. */
  onDetails: (item: BoardTask) => void
  onStart: (item: BoardTask) => void
  onMove: (item: BoardTask, stage: string) => void
  onDelete: (item: BoardTask) => void
}

export interface TaskCardProps extends TaskCardActions {
  item: BoardTask
  showProject: boolean
}

export function TaskCard({ item, showProject, onOpen, onDetails, onStart, onMove, onDelete }: TaskCardProps): React.JSX.Element {
  const { task, project, board } = item
  const fields = shortFields(item)
  // While a run is going, it alone says where the task is
  const going = isUnfinished(task)
  // The column says the rest
  const saysMore = task.started && (task.noChanges || ['waiting', 'stopped', 'failed'].includes(task.status))
  const isHeld = !going && task.started && task.status === 'done' && task.stage === board.moves.asks && task.openChecks != null
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: task.id, disabled: going })

  return (
    <li ref={setNodeRef} aria-label={task.title} className={cn('flex items-start border-b border-border', isDragging && 'opacity-40')}>
      {/* Dragging is for the pointer only: the menu does the same from the keyboard */}
      <button
        type="button"
        {...listeners}
        onClick={() => onOpen(item)}
        className="min-w-0 flex-1 px-3 py-2.5 text-left hover:bg-bg-raised"
      >
        <span className="block text-sm font-semibold text-text [overflow-wrap:anywhere]">{task.title}</span>
        {showProject && <span className="block truncate text-xs text-text-muted">{project.name}</span>}
        {task.description !== '' && task.description !== task.title && (
          <span className="mt-0.5 line-clamp-2 text-xs text-text-muted">{task.description}</span>
        )}
        {fields.length > 0 && <span className="mt-1 block text-xs text-text-muted">{fields.join(' · ')}</span>}
        {item.waitsFor != null && item.waitsFor.length > 0 && <StateLabel state="waiting" className="mt-1 text-xs whitespace-normal">Blocked by {item.waitsFor.join(', ')}</StateLabel>}
        {isHeld && (
          <StateLabel state="needs-you" className="mt-1 text-xs whitespace-normal">Not done yet: {task.openChecks?.join(', and ')}</StateLabel>
        )}
        <AttachedChips items={task.items} />
        {saysMore && !isHeld && <TaskState task={task} className="mt-1 text-xs" />}
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Actions for ${task.title}`}>
            <MoreHorizontal size={16} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!going && <DropdownMenuItem onSelect={() => onStart(item)}>{task.started ? 'Run again' : 'Start'}</DropdownMenuItem>}
          {task.started && <DropdownMenuItem onSelect={() => onOpen(item)}>Open run</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => onDetails(item)}>{task.started ? 'Details' : 'Edit'}</DropdownMenuItem>
          {!going && <DropdownMenuSeparator />}
          {!going &&
            board.stages.filter(({ id }) => id !== runStage(board) && id !== task.stage).map(({ id, name }) => (
              <DropdownMenuItem key={id} onSelect={() => onMove(item, id)}>Move to {name}</DropdownMenuItem>
            ))}
          {!task.started && <DropdownMenuSeparator />}
          {!task.started && <DropdownMenuItem destructive onSelect={() => onDelete(item)}>Delete</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}
