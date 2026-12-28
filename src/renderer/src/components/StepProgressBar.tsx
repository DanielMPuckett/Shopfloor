import * as React from 'react'
import { Circle, Loader2, CheckCircle2, XCircle } from 'lucide-react'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type StepStatus = 'pending' | 'running' | 'done' | 'failed'

export interface PipelineStep {
  name: string
  status: StepStatus
}

interface StepProgressBarProps {
  steps: PipelineStep[]
}

// ---------------------------------------------------------------------------
// Status icon
// ---------------------------------------------------------------------------

function StepIcon({ status }: { status: StepStatus }): React.JSX.Element {
  switch (status) {
    case 'pending':
      return <Circle size={12} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
    case 'running':
      return (
        <Loader2
          size={12}
          className="animate-spin"
          style={{ color: 'var(--color-running)', flexShrink: 0 }}
        />
      )
    case 'done':
      return <CheckCircle2 size={12} style={{ color: 'var(--color-success)', flexShrink: 0 }} />
    case 'failed':
      return <XCircle size={12} style={{ color: 'var(--color-error)', flexShrink: 0 }} />
    default:
      return <Circle size={12} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
  }
}

function statusColor(status: StepStatus): string {
  switch (status) {
    case 'pending':
      return 'var(--color-text-muted)'
    case 'running':
      return 'var(--color-running)'
    case 'done':
      return 'var(--color-success)'
    case 'failed':
      return 'var(--color-error)'
    default:
      return 'var(--color-text-muted)'
  }
}

function statusBg(status: StepStatus): string {
  switch (status) {
    case 'pending':
      return 'color-mix(in srgb, var(--color-text-muted) 10%, transparent)'
    case 'running':
      return 'color-mix(in srgb, var(--color-running) 12%, transparent)'
    case 'done':
      return 'color-mix(in srgb, var(--color-success) 12%, transparent)'
    case 'failed':
      return 'color-mix(in srgb, var(--color-error) 12%, transparent)'
    default:
      return 'color-mix(in srgb, var(--color-text-muted) 10%, transparent)'
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function StepProgressBar({ steps }: StepProgressBarProps): React.JSX.Element | null {
  if (steps.length === 0) return null

  return (
    <div
      data-testid="step-progress-bar"
      role="list"
      aria-label="Pipeline steps"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '0.375rem',
        padding: '0.625rem 1rem',
        borderBottom: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-bg)',
        flexShrink: 0
      }}
    >
      {steps.map((step, i) => (
        <div
          key={`${step.name}-${i}`}
          role="listitem"
          aria-label={`${step.name}: ${step.status}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.3rem',
            padding: '0.1875rem 0.5rem',
            borderRadius: '999px',
            fontSize: 'var(--text-2xs)',
            fontWeight: 500,
            backgroundColor: statusBg(step.status),
            color: statusColor(step.status),
            border: `1px solid color-mix(in srgb, ${statusColor(step.status)} 25%, transparent)`,
            whiteSpace: 'nowrap'
          }}
        >
          <StepIcon status={step.status} />
          <span>{step.name}</span>
        </div>
      ))}
    </div>
  )
}
