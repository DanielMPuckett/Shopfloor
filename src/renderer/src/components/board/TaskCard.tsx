import * as React from 'react'
import { useDraggable } from '@dnd-kit/core'
import { MoreHorizontal } from 'lucide-react'
import type { Project, Task, TaskStage } from '@shared/ipc-types'
import { AttachedChips } from '@components/items/AttachedItems'
import { TaskState } from '@components/TaskState'
import { Button } from '@components/ui/Button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@components/ui/DropdownMenu'
import { isUnfinished } from '@renderer/lib/task-status'
import { cn } from '@renderer/lib/utils'

export interface BoardTask {
  task: Task
  project: Project
}

/** The columns in their order. */
export const STAGES: Array<{ stage: TaskStage; label: string }> = [
  { stage: 'backlog', label: 'Backlog' },
  { stage: 'running', label: 'Running' },
  { stage: 'needs-you', label: 'Needs you' },
  { stage: 'in-review', label: 'In review' },
  { stage: 'done', label: 'Done' }
]

export interface TaskCardActions {
  onOpen: (item: BoardTask) => void
  /** To Running means starting it. */
  onMove: (item: BoardTask, stage: TaskStage) => void
  onDelete: (item: BoardTask) => void
}

export interface TaskCardProps extends TaskCardActions {
  item: BoardTask
  showProject: boolean
}

export function TaskCard({ item, showProject, onOpen, onMove, onDelete }: TaskCardProps): React.JSX.Element {
  const { task, project } = item
  // While a run is going, it alone says where the task is
  const going = isUnfinished(task)
  // The column says the rest
  const saysMore = task.started && (task.noChanges || ['waiting', 'stopped', 'failed'].includes(task.status))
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
        <AttachedChips items={task.items} />
        {saysMore && <TaskState task={task} className="mt-1 text-xs" />}
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Actions for ${task.title}`}>
            <MoreHorizontal size={16} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!going && <DropdownMenuItem onSelect={() => onMove(item, 'running')}>{task.started ? 'Run again' : 'Start'}</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => onOpen(item)}>{task.started ? 'Open run' : 'Edit'}</DropdownMenuItem>
          {!going && <DropdownMenuSeparator />}
          {!going &&
            STAGES.filter(({ stage }) => stage !== 'running' && stage !== task.stage).map(({ stage, label }) => (
              <DropdownMenuItem key={stage} onSelect={() => onMove(item, stage)}>Move to {label}</DropdownMenuItem>
            ))}
          {!task.started && <DropdownMenuSeparator />}
          {!task.started && <DropdownMenuItem destructive onSelect={() => onDelete(item)}>Delete</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}
