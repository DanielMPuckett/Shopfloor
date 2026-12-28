import * as React from 'react'
import type { Task, Run } from '@shared/ipc-types'
import { StateLabel, type WorkState } from '@components/ui/StateLabel'

// ---------------------------------------------------------------------------
// Status badge
// ---------------------------------------------------------------------------

interface StatusBadgeProps {
  status: Task['status'] | 'stopped' | 'no-changes'
}

function badgeOf(task: Task, run: Run | null | undefined): StatusBadgeProps['status'] {
  if (task.status === 'failed' && run?.stopped === true) return 'stopped'
  if (task.status === 'success' && run?.noChanges === true) return 'no-changes'
  return task.status
}

function StatusBadge({ status }: StatusBadgeProps): React.JSX.Element {
  const states: Record<StatusBadgeProps['status'], { state: WorkState; label: string }> = {
    pending: { state: 'waiting', label: 'Pending' },
    running: { state: 'running', label: 'Running' },
    success: { state: 'done', label: 'Success' },
    stopped: { state: 'waiting', label: 'Stopped' },
    'no-changes': { state: 'needs-you', label: 'No changes' },
    failed: { state: 'failed', label: 'Failed' }
  }

  return (
    <StateLabel state={states[status].state} className="text-2xs">
      {states[status].label}
    </StateLabel>
  )
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface TaskListProps {
  tasks: Task[]
  selectedTaskId: string | null
  runs: Record<string, Run | null>
  onTaskSelect: (taskId: string) => void
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function TaskList({ tasks, selectedTaskId, runs, onTaskSelect }: TaskListProps): React.JSX.Element {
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
        flex: 1,
        listStyle: 'none',
        margin: 0,
        padding: '0.5rem',
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.25rem'
      }}
    >
      {tasks.map((task) => {
        const run = runs[task.id]
        const isSelected = task.id === selectedTaskId
        const hasActiveRun = run !== null && run !== undefined && (run.status === 'running' || run.status === 'pending')

        return (
          <li
            key={task.id}
            role="option"
            aria-selected={isSelected}
            onClick={() => onTaskSelect(task.id)}
            style={{
              padding: '0.75rem',
              borderRadius: 'var(--radius-md)',
              cursor: 'pointer',
              border: isSelected
                ? '1px solid var(--color-accent)'
                : '1px solid var(--color-border)',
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
              <StatusBadge status={badgeOf(task, run)} />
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

            {/* Running indicator */}
            {hasActiveRun && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                  fontSize: 'var(--text-2xs)',
                  color: 'var(--color-accent)'
                }}
              >
                <span
                  style={{
                    width: '6px',
                    height: '6px',
                    borderRadius: '50%',
                    backgroundColor: 'var(--color-accent)',
                    animation: 'pulse 1.5s ease-in-out infinite'
                  }}
                />
                <span>Pipeline running…</span>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
