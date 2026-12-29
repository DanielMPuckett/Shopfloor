import * as React from 'react'
import type { Task, Run } from '@shared/ipc-types'
import { StateLabel } from '@components/ui/StateLabel'
import { taskState } from '@renderer/lib/run-state'

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface TaskListProps {
  tasks: Task[]
  selectedTaskId: string | null
  runs: Record<string, Run | null>
  /** Runs that are waiting for the person. */
  pausedRunIds?: ReadonlySet<string>
  onTaskSelect: (taskId: string) => void
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function TaskList({ tasks, selectedTaskId, runs, pausedRunIds, onTaskSelect }: TaskListProps): React.JSX.Element {
  if (tasks.length === 0) {
    return (
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.5rem',
          padding: '2rem 1rem',
          color: 'var(--color-text-muted)',
          textAlign: 'center'
        }}
      >
        <p style={{ fontSize: 'var(--text-sm)', fontWeight: 500, color: 'var(--color-text-muted)' }}>
          No tasks yet
        </p>
        <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
          Submit a task below to get started
        </p>
      </div>
    )
  }

  return (
    <ul
      role="listbox"
      aria-label="Tasks"
      style={{
        flex: '1 0 12rem',
        listStyle: 'none',
        margin: 0,
        padding: 0,
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column'
      }}
    >
      {tasks.map((task) => {
        const run = runs[task.id]
        const isSelected = task.id === selectedTaskId
        const { state, label } = taskState(task, run, run != null && pausedRunIds?.has(run.id))

        return (
          <li
            key={task.id}
            role="option"
            aria-selected={isSelected}
            tabIndex={task.id === (selectedTaskId ?? tasks[0]?.id) ? 0 : -1}
            onClick={() => onTaskSelect(task.id)}
            onKeyDown={(e) => {
              const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
              if (move !== 0) {
                e.preventDefault()
                const next = (move === 1 ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling) as HTMLElement | null
                next?.focus()
                next?.click()
              } else if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onTaskSelect(task.id)
              }
            }}
            style={{
              padding: '0.75rem',
              cursor: 'pointer',
              borderBottom: '1px solid var(--color-border)',
              outlineOffset: -2,
              backgroundColor: isSelected
                ? 'var(--color-accent-subtle)'
                : 'var(--color-bg)',
              transition: 'background-color 0.1s ease, border-color 0.1s ease',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.375rem'
            }}
            onMouseEnter={(e) => {
              if (!isSelected) {
                e.currentTarget.style.backgroundColor = 'var(--color-bg-subtle)'
              }
            }}
            onMouseLeave={(e) => {
              if (!isSelected) {
                e.currentTarget.style.backgroundColor = 'var(--color-bg)'
              }
            }}
          >
            {/* Title row */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.5rem'
              }}
            >
              <span
                style={{
                  fontSize: 'var(--text-sm)',
                  fontWeight: 600,
                  color: 'var(--color-text)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  flex: 1
                }}
              >
                {task.title}
              </span>
              <StateLabel state={state} className="text-2xs">{label}</StateLabel>
            </div>

            {/* Description preview */}
            <p
              style={{
                fontSize: 'var(--text-xs)',
                color: 'var(--color-text-muted)',
                overflow: 'hidden',
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                lineHeight: '1.4',
                margin: 0
              }}
            >
              {task.description}
            </p>

            {run?.pipelineName != null && <span className="text-2xs text-text-muted">{run.pipelineName} pipeline</span>}
          </li>
        )
      })}
    </ul>
  )
}
