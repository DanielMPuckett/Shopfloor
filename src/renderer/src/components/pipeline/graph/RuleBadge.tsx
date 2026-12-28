import * as React from 'react'
import { Lock, Unlock, Flag } from 'lucide-react'
import type { Rule } from '@shared/pipeline-types'
import { T, alpha } from './tokens'

export interface OverrideSubmitResult {
  ok: boolean
  error?: string
}

export function RuleBadge({
  rule,
  hasPendingGate,
  overriddenNote,
  onSubmitOverride
}: {
  rule: Rule
  /** Whether a run is currently paused on this exact rule, awaiting a bypass decision (M1-07's rule-override stop gate). */
  hasPendingGate: boolean
  /** The reason text of the most recent successful override on this rule, if any. */
  overriddenNote?: string
  onSubmitOverride: (reason: string) => Promise<OverrideSubmitResult>
}): React.JSX.Element {
  const [open, setOpen] = React.useState(false)
  const [reason, setReason] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  const style: React.CSSProperties =
    rule.tier === 'locked'
      ? { border: `2px solid ${T.ink}`, background: T.side }
      : rule.tier === 'overridable'
        ? { border: `1px dashed ${T.muted}`, background: 'transparent' }
        : { border: `1px dotted ${T.muted}`, background: 'transparent', opacity: 0.85 }
  const Icon = rule.tier === 'locked' ? Lock : rule.tier === 'overridable' ? Unlock : Flag
  const ruleLabel = ruleText(rule)

  async function submit(): Promise<void> {
    if (reason.trim() === '') {
      setError('A reason is required.')
      return
    }
    setSubmitting(true)
    try {
      const result = await onSubmitOverride(reason.trim())
      if (result.ok) {
        setOpen(false)
        setReason('')
        setError(null)
      } else {
        setError(result.error ?? 'Could not record the override.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  function cancel(): void {
    setOpen(false)
    setReason('')
    setError(null)
  }

  return (
    <div style={{ fontFamily: T.font }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '2px 8px',
          borderRadius: 'var(--radius-md)',
          fontSize: 'var(--text-xs)',
          color: T.ink,
          ...style
        }}
      >
        <Icon size={12} />
        <span>{ruleLabel}</span>
        {rule.tier === 'overridable' && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            style={{
              marginLeft: 4,
              fontSize: 'var(--text-2xs)',
              background: hasPendingGate ? alpha(T.needsYou, 20) : 'transparent',
              border: `1px solid ${hasPendingGate ? T.needsYou : T.muted}`,
              borderRadius: 'var(--radius-md)',
              color: hasPendingGate ? T.needsYou : T.muted,
              cursor: 'pointer',
              padding: '1px 6px'
            }}
          >
            Override
          </button>
        )}
      </div>
      {open && (
        <div style={{ marginTop: 6, paddingLeft: 10, borderLeft: `2px solid ${T.line}` }}>
          <label style={{ display: 'block', fontSize: 'var(--text-2xs)', color: T.muted, marginBottom: 4 }}>
            Why is it safe to skip this rule right now?
          </label>
          <textarea
            value={reason}
            onChange={(e) => {
              setReason(e.target.value)
              if (error != null) setError(null)
            }}
            rows={2}
            style={{
              width: '100%',
              background: T.floor,
              border: `1px solid ${error != null ? T.failed : T.line}`,
              color: T.ink,
              fontFamily: T.font,
              fontSize: 'var(--text-xs)',
              padding: 5,
              resize: 'vertical'
            }}
          />
          {error != null && <div style={{ color: T.failed, fontSize: 'var(--text-2xs)', marginTop: 3 }}>{error}</div>}
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            <button
              type="button"
              disabled={submitting}
              onClick={() => { void submit() }}
              style={{
                background: T.running,
                border: 'none',
                color: T.floor,
                padding: '4px 12px',
                fontFamily: T.font,
                fontSize: 'var(--text-2xs)',
                cursor: submitting ? 'wait' : 'pointer'
              }}
            >
              Override
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={cancel}
              style={{
                background: 'transparent',
                border: `1px solid ${T.muted}`,
                color: T.muted,
                padding: '4px 12px',
                fontFamily: T.font,
                fontSize: 'var(--text-2xs)',
                cursor: 'pointer'
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {overriddenNote != null && !open && (
        <div style={{ marginTop: 4, fontSize: 'var(--text-2xs)', color: T.needsYou, paddingLeft: 10 }}>
          Overridden: &quot;{overriddenNote}&quot;
        </div>
      )}
    </div>
  )
}

function ruleText(rule: Rule): string {
  switch (rule.kind) {
    case 'branch':
      return 'Branch on recorded result'
    case 'loop':
      return `Loop (max ${rule.maxIterations ?? '?'})`
    case 'fallback':
      return 'Fallback on failure'
    case 'judgment-call':
      return 'Judgment call'
    default:
      return rule.kind
  }
}
