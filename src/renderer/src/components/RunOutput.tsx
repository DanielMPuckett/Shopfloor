import * as React from 'react'
import { IPC_CHANNELS } from '@shared/ipc-types'
import type { AgentMessage } from '@shared/ipc-types'
import { StepProgressBar } from '@components/StepProgressBar'
import type { PipelineStep, StepStatus } from '@components/StepProgressBar'
import { Button } from '@components/ui/Button'
import { ArrowDown } from 'lucide-react'

// ---------------------------------------------------------------------------
// Types for display items in the output stream
// ---------------------------------------------------------------------------

type OutputItem =
  | { kind: 'step-start'; id: string; stepName: string }
  | { kind: 'message'; id: string; msg: AgentMessage }
  | { kind: 'step-end'; id: string; stepName: string; success: boolean }
  | { kind: 'completed'; id: string }
  | { kind: 'failed'; id: string; error: string }

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function messageColor(type: AgentMessage['type']): string {
  switch (type) {
    case 'shell-stderr':
    case 'error':
      return 'var(--color-error)'
    case 'shell-stdout':
      return 'var(--color-text)'
    case 'token':
      return 'var(--color-text)'
    case 'info':
      return 'var(--color-info)'
    default:
      return 'var(--color-text)'
  }
}

function messageOpacity(type: AgentMessage['type']): number {
  if (type === 'info') return 0.75
  if (type === 'token') return 0.9
  return 1
}

function isAtBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight < 10
}

function deriveSteps(items: OutputItem[]): PipelineStep[] {
  const stepMap = new Map<string, StepStatus>()
  for (const item of items) {
    if (item.kind === 'step-start') {
      if (!stepMap.has(item.stepName)) {
        stepMap.set(item.stepName, 'running')
      }
    } else if (item.kind === 'step-end') {
      stepMap.set(item.stepName, item.success ? 'done' : 'failed')
    }
  }
  return Array.from(stepMap.entries()).map(([name, status]) => ({ name, status }))
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface RunOutputProps {
  runId: string | null
  /** Pre-set scroll state for Storybook / testing only */
  initialScrolledUp?: boolean
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function RunOutput({ runId, initialScrolledUp = false }: RunOutputProps): React.JSX.Element {
  const [items, setItems] = React.useState<OutputItem[]>([])
  const [isUserScrolled, setIsUserScrolled] = React.useState(initialScrolledUp)
  const preRef = React.useRef<HTMLPreElement>(null)

  // Track whether user has scrolled away from the bottom
  React.useEffect(() => {
    const el = preRef.current
    if (el === null) return

    function handleScroll(): void {
      if (preRef.current !== null) {
        setIsUserScrolled(!isAtBottom(preRef.current))
      }
    }

    el.addEventListener('scroll', handleScroll, { passive: true })
    return (): void => el.removeEventListener('scroll', handleScroll)
  }, [runId])

  // Auto-scroll to bottom when new items arrive (unless user scrolled up)
  React.useEffect(() => {
    if (!isUserScrolled && preRef.current !== null) {
      preRef.current.scrollTop = preRef.current.scrollHeight
    }
  }, [items, isUserScrolled])

  // Reset output and scroll state when runId changes
  React.useEffect(() => {
    setItems([])
    setIsUserScrolled(initialScrolledUp)
  }, [runId, initialScrolledUp])

  // Listen to IPC events
  React.useEffect(() => {
    if (runId === null) return

    function onStepStarted(_event: unknown, payload: unknown): void {
      const p = payload as { runId?: string; stepName?: string }
      if (p.runId !== undefined && p.runId !== runId) return
      setItems((prev) => [
        ...prev,
        { kind: 'step-start', id: `${Date.now()}-${Math.random()}`, stepName: p.stepName ?? '(unknown step)' }
      ])
    }

    function onMessage(_event: unknown, payload: unknown): void {
      const msg = payload as AgentMessage
      if (msg.runId !== undefined && msg.runId !== runId) return
      setItems((prev) => [
        ...prev,
        { kind: 'message', id: `${Date.now()}-${Math.random()}`, msg }
      ])
    }

    function onStepCompleted(_event: unknown, payload: unknown): void {
      const p = payload as { runId?: string; stepName?: string; success?: boolean }
      if (p.runId !== undefined && p.runId !== runId) return
      setItems((prev) => [
        ...prev,
        {
          kind: 'step-end',
          id: `${Date.now()}-${Math.random()}`,
          stepName: p.stepName ?? '(unknown step)',
          success: p.success !== false
        }
      ])
    }

    function onCompleted(_event: unknown, payload: unknown): void {
      const p = payload as { runId?: string }
      if (p.runId !== undefined && p.runId !== runId) return
      setItems((prev) => [...prev, { kind: 'completed', id: `${Date.now()}-${Math.random()}` }])
    }

    function onFailed(_event: unknown, payload: unknown): void {
      const p = payload as { runId?: string; error?: string }
      if (p.runId !== undefined && p.runId !== runId) return
      setItems((prev) => [
        ...prev,
        { kind: 'failed', id: `${Date.now()}-${Math.random()}`, error: p.error ?? 'Unknown error' }
      ])
    }

    const ipc = window.electron.ipcRenderer

    const cleanupStepStarted = ipc.on(IPC_CHANNELS.RUN_STEP_STARTED, onStepStarted)
    const cleanupMessage = ipc.on(IPC_CHANNELS.RUN_MESSAGE, onMessage)
    const cleanupStepCompleted = ipc.on(IPC_CHANNELS.RUN_STEP_COMPLETED, onStepCompleted)
    const cleanupCompleted = ipc.on(IPC_CHANNELS.RUN_COMPLETED, onCompleted)
    const cleanupFailed = ipc.on(IPC_CHANNELS.RUN_FAILED, onFailed)

    return (): void => {
      if (typeof cleanupStepStarted === 'function') cleanupStepStarted()
      if (typeof cleanupMessage === 'function') cleanupMessage()
      if (typeof cleanupStepCompleted === 'function') cleanupStepCompleted()
      if (typeof cleanupCompleted === 'function') cleanupCompleted()
      if (typeof cleanupFailed === 'function') cleanupFailed()
    }
  }, [runId])

  function scrollToBottom(): void {
    if (preRef.current !== null) {
      preRef.current.scrollTop = preRef.current.scrollHeight
    }
    setIsUserScrolled(false)
  }

  if (runId === null) {
    return (
      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--color-text-muted)',
          fontSize: '0.875rem'
        }}
      >
        Select a task to view its output
      </div>
    )
  }

  const steps = deriveSteps(items)

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        backgroundColor: 'var(--color-bg-subtle)'
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '0.75rem 1rem',
          borderBottom: '1px solid var(--color-border)',
          fontSize: '0.75rem',
          fontWeight: 600,
          letterSpacing: '0.05em',
          textTransform: 'uppercase',
          color: 'var(--color-text-muted)',
          backgroundColor: 'var(--color-bg)',
          flexShrink: 0
        }}
      >
        Pipeline Output
      </div>

      {/* Step progress bar */}
      <StepProgressBar steps={steps} />

      {/* Scrollable output area — position: relative so the scroll button can anchor */}
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        <pre
          ref={preRef}
          style={{
            height: '100%',
            overflow: 'auto',
            padding: '1rem',
            margin: 0,
            fontFamily: 'var(--font-mono)',
            fontSize: '0.8125rem',
            lineHeight: '1.6',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            color: 'var(--color-text)',
            backgroundColor: 'var(--color-bg-subtle)'
          }}
        >
          {items.length === 0 && (
            <span style={{ color: 'var(--color-text-muted)' }}>Waiting for output…</span>
          )}

          {items.map((item) => {
            if (item.kind === 'step-start') {
              return (
                <div
                  key={item.id}
                  style={{
                    color: 'var(--color-accent)',
                    fontWeight: 600,
                    marginTop: '0.75rem',
                    marginBottom: '0.25rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem'
                  }}
                >
                  <span>▶</span>
                  <span>{item.stepName}</span>
                </div>
              )
            }

            if (item.kind === 'message') {
              return (
                <span
                  key={item.id}
                  data-msg-type={item.msg.type}
                  style={{
                    color: messageColor(item.msg.type),
                    opacity: messageOpacity(item.msg.type),
                    display: item.msg.type === 'token' ? 'inline' : 'block'
                  }}
                >
                  {item.msg.type !== 'token' && item.msg.type !== 'info' && (
                    <span style={{ opacity: 0.5, marginRight: '0.5rem' }}>
                      {item.msg.type === 'shell-stdout' ? '$' : item.msg.type === 'shell-stderr' ? '!' : '✖'}
                    </span>
                  )}
                  {item.msg.content}
                  {item.msg.type === 'token' ? '' : '\n'}
                </span>
              )
            }

            if (item.kind === 'step-end') {
              return (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    marginTop: '0.25rem',
                    marginBottom: '0.5rem',
                    fontSize: '0.75rem',
                    color: item.success ? 'var(--color-success)' : 'var(--color-error)'
                  }}
                >
                  <span>{item.success ? '✔' : '✖'}</span>
                  <span>
                    {item.stepName} {item.success ? 'completed' : 'failed'}
                  </span>
                </div>
              )
            }

            if (item.kind === 'completed') {
              return (
                <div
                  key={item.id}
                  data-testid="run-status-badge"
                  role="status"
                  style={{
                    marginTop: '1rem',
                    padding: '0.75rem 1rem',
                    borderRadius: '0.375rem',
                    backgroundColor: 'color-mix(in srgb, var(--color-success) 12%, transparent)',
                    border: '1px solid color-mix(in srgb, var(--color-success) 30%, transparent)',
                    color: 'var(--color-success)',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem'
                  }}
                >
                  <span>✔</span>
                  <span>Pipeline completed successfully</span>
                </div>
              )
            }

            if (item.kind === 'failed') {
              return (
                <div
                  key={item.id}
                  data-testid="run-status-badge"
                  role="alert"
                  style={{
                    marginTop: '1rem',
                    padding: '0.75rem 1rem',
                    borderRadius: '0.375rem',
                    backgroundColor: 'color-mix(in srgb, var(--color-error) 12%, transparent)',
                    border: '1px solid color-mix(in srgb, var(--color-error) 30%, transparent)',
                    color: 'var(--color-error)',
                    fontWeight: 500
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span>✖</span>
                    <span>Pipeline failed</span>
                  </div>
                  <div style={{ opacity: 0.85, fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>
                    {item.error}
                  </div>
                </div>
              )
            }

            return null
          })}
        </pre>

        {/* Scroll to bottom button */}
        {isUserScrolled && (
          <Button
            variant="secondary"
            size="sm"
            onClick={scrollToBottom}
            aria-label="Scroll to bottom"
            style={{
              position: 'absolute',
              bottom: '1rem',
              right: '1rem',
              boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
              gap: '0.375rem'
            }}
          >
            <ArrowDown size={14} />
            Scroll to bottom
          </Button>
        )}
      </div>
    </div>
  )
}
