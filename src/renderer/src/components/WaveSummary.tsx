import * as React from 'react'
import type { WaveSummary as WaveSummaryData, WaveStep } from '@shared/ipc-types'

export interface WaveSummaryProps {
  summary: WaveSummaryData
  waveResult: 'success' | 'failed'
  taskTitle: string
  challengeAvailable: boolean
  onContinueToChallenge: () => void
  onSkip: () => void
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

function getDelta(
  current: number | null,
  previous: number | null
): { pct: number; direction: 'up' | 'down' } | null {
  if (current == null || previous == null || previous === 0) return null
  const pct = Math.round(((current - previous) / previous) * 100)
  return { pct: Math.abs(pct), direction: pct <= 0 ? 'down' : 'up' }
}

// ---------------------------------------------------------------------------
// Step breakdown table
// ---------------------------------------------------------------------------

function StepTable({ steps }: { steps: WaveStep[] }): React.JSX.Element {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
      <thead>
        <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
          <th style={{ textAlign: 'left', padding: '6px 0', color: 'var(--color-text-faint)', fontWeight: 600, letterSpacing: '0.06em', fontSize: 10 }}>MACHINE</th>
          <th style={{ textAlign: 'right', padding: '6px 8px', color: 'var(--color-text-faint)', fontWeight: 600, letterSpacing: '0.06em', fontSize: 10 }}>POWER IN</th>
          <th style={{ textAlign: 'right', padding: '6px 8px', color: 'var(--color-text-faint)', fontWeight: 600, letterSpacing: '0.06em', fontSize: 10 }}>POWER OUT</th>
          <th style={{ textAlign: 'right', padding: '6px 0', color: 'var(--color-text-faint)', fontWeight: 600, letterSpacing: '0.06em', fontSize: 10 }}>TIME</th>
        </tr>
      </thead>
      <tbody>
        {steps.map((step) => (
          <tr key={step.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
            <td style={{ padding: '7px 0', color: 'var(--color-text)' }}>{step.stepName}</td>
            <td style={{ padding: '7px 8px', textAlign: 'right', color: 'var(--color-text-muted)', fontFamily: 'var(--font-mono)' }}>
              {step.inputTokens != null ? step.inputTokens.toLocaleString() : '—'}
            </td>
            <td style={{ padding: '7px 8px', textAlign: 'right', color: 'var(--color-text-muted)', fontFamily: 'var(--font-mono)' }}>
              {step.outputTokens != null ? step.outputTokens.toLocaleString() : '—'}
            </td>
            <td style={{ padding: '7px 0', textAlign: 'right', color: 'var(--color-text-faint)', fontFamily: 'var(--font-mono)' }}>
              {step.durationMs != null ? formatMs(step.durationMs) : '—'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ---------------------------------------------------------------------------
// WaveSummary — Variant A: Full-screen overlay modal
// ---------------------------------------------------------------------------

export function WaveSummary({
  summary,
  waveResult,
  taskTitle,
  challengeAvailable,
  onContinueToChallenge,
  onSkip,
}: WaveSummaryProps): React.JSX.Element {
  const [expanded, setExpanded] = React.useState(true)

  const totalIn = summary.totalInputTokens
  const totalOut = summary.totalOutputTokens
  const totalCurrent = totalIn != null && totalOut != null ? totalIn + totalOut : null

  const prevIn = summary.previousWave?.totalInputTokens ?? null
  const prevOut = summary.previousWave?.totalOutputTokens ?? null
  const totalPrev = prevIn != null && prevOut != null ? prevIn + prevOut : null

  const delta = getDelta(totalCurrent, totalPrev)

  const isSuccess = waveResult === 'success'
  const resultColor = isSuccess ? 'var(--color-success)' : 'var(--color-error)'
  const resultBg = isSuccess ? 'rgba(22,163,74,0.08)' : 'rgba(220,38,38,0.08)'

  return (
    <div
      style={{
        position: 'absolute', inset: 0,
        background: 'rgba(0,0,0,0.7)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 100,
      }}
    >
      <div
        style={{
          width: 540,
          background: 'var(--color-bg-raised)',
          borderRadius: 16,
          border: '1px solid var(--color-border)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
          overflow: 'hidden',
        }}
      >
        {/* Result header */}
        <div
          style={{
            padding: '28px 32px 24px',
            textAlign: 'center',
            borderBottom: '1px solid var(--color-border)',
            background: resultBg,
          }}
        >
          <div
            style={{
              fontSize: 11, fontWeight: 700,
              letterSpacing: '0.12em',
              color: resultColor,
              marginBottom: 6,
            }}
          >
            {isSuccess ? 'WAVE COMPLETE' : 'WAVE FAILED'}
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--color-text)', marginBottom: 4 }}>
            {taskTitle}
          </div>
        </div>

        {/* Stats */}
        <div style={{ padding: '20px 32px', borderBottom: '1px solid var(--color-border)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--color-text-faint)', marginBottom: 2 }}>
                POWER CONSUMED
              </div>
              <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--color-text)', fontFamily: 'var(--font-mono)' }}>
                {totalCurrent != null ? `⚡ ${totalCurrent.toLocaleString()}` : '⚡ —'}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--color-text-faint)', marginBottom: 2 }}>
                PRODUCTION EFFICIENCY
              </div>
              {delta == null ? (
                <span style={{ fontSize: 13, color: 'var(--color-text-faint)' }}>— first wave</span>
              ) : (
                <span
                  style={{
                    fontSize: 13, fontWeight: 700,
                    color: delta.direction === 'down' ? 'var(--color-success)' : 'var(--color-error)',
                  }}
                >
                  {delta.direction === 'down' ? '↓' : '↑'} {delta.pct}% from last wave
                </span>
              )}
            </div>
          </div>

          {/* Per-machine breakdown toggle */}
          <button
            onClick={() => setExpanded((e) => !e)}
            style={{
              width: '100%', padding: 6,
              background: 'var(--color-bg)',
              border: '1px solid var(--color-border)',
              borderRadius: 6, cursor: 'pointer',
              color: 'var(--color-text-muted)', fontSize: 11,
            }}
          >
            {expanded ? '▲' : '▼'} Per-machine breakdown
          </button>
          {expanded && (
            <div style={{ marginTop: 12 }}>
              <StepTable steps={summary.steps} />
            </div>
          )}
        </div>

        {/* CTAs */}
        <div style={{ padding: '20px 32px' }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              onClick={onSkip}
              style={{
                flex: 1, padding: 10, borderRadius: 8,
                border: '1px solid var(--color-border)',
                background: 'transparent',
                color: 'var(--color-text-muted)',
                fontSize: 13, fontWeight: 600, cursor: 'pointer',
              }}
            >
              Return to workspace
            </button>
            {isSuccess && challengeAvailable && (
              <button
                onClick={onContinueToChallenge}
                style={{
                  flex: 1, padding: 10, borderRadius: 8, border: 'none',
                  background: 'var(--color-accent)',
                  color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer',
                }}
              >
                Continue to Challenge →
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
