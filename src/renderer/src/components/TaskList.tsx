import * as React from 'react'
import type { Task, Run } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// Status badge
// ---------------------------------------------------------------------------

interface StatusBadgeProps {
  status: Task['status']
}

function StatusBadge({ status }: StatusBadgeProps): React.JSX.Element {
  const styles: Record<Task['status'], React.CSSProperties> = {
    pending: {
      backgroundColor: 'color-mix(in srgb, var(--color-text-muted) 15%, transparent)',
      color: 'var(--color-text-muted)',
      border: '1px solid color-mix(in srgb, var(--color-text-muted) 30%, transparent)'
    },
    running: {
      backgroundColor: 'color-mix(in srgb, var(--color-accent) 15%, transparent)',
      color: 'var(--color-accent)',
      border: '1px solid color-mix(in srgb, var(--color-accent) 30%, transparent)'
    },
    success: {
      backgroundColor: 'color-mix(in srgb, var(--color-success) 15%, transparent)',
      color: 'var(--color-success)',
      border: '1px solid color-mix(in srgb, var(--color-success) 30%, transparent)'
    },
    failed: {
      backgroundColor: 'color-mix(in srgb, var(--color-error) 15%, transparent)',
      color: 'var(--color-error)',
      border: '1px solid color-mix(in srgb, var(--color-error) 30%, transparent)'
    }
  }

  const labels: Record<Task['status'], string> = {
    pending: 'Pending',
    running: 'Running',
    success: 'Success',
    failed: 'Failed'
  }

  return (
    <span
      style={{
        display: 'inline-block',
        fontSize: '0.6875rem',
        fontWeight: 500,
        padding: '0.125rem 0.5rem',
        borderRadius: '999px',
        lineHeight: '1.5',
        whiteSpace: 'nowrap',
        ...styles[status]
      }}
    >
      {labels[status]}
    </span>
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
        <span style={{ fontSize: '1.5rem' }}>📋</span>
        <p style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--color-text-muted)' }}>
          No tasks yet
        </p>
        <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', opacity: 0.75 }}>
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
              borderRadius: '0.5rem',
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
                  fontSize: '0.875rem',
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
              <StatusBadge status={task.status} />
            </div>

            {/* Description preview */}
            <p
              style={{
                fontSize: '0.75rem',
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

            {/* Running indicator */}
            {hasActiveRun && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                  fontSize: '0.6875rem',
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
