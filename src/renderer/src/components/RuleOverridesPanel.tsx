import * as React from 'react'
import type { RuleOverride } from '@shared/ipc-types'

// Post-milestone-5 rule-override display ticket: the read/display half of
// rule overrides (recording has worked since Milestone 1 — see
// `rule-override-service.ts`). Fetches via the new `rule-overrides:list-
// for-run` IPC channel on mount, keyed on [projectPath, runId] rather than
// any run-completion event, so it also works when navigating back into a
// completed run's view — not just live, in-session (that's
// `GraphCanvas.tsx`'s own `overrideNotes` map, which this panel
// deliberately does not read from).
//
// Renders nothing at all when there are no overrides for this run — no
// empty-state chrome — matching the "no empty/placeholder section" spirit
// used for the PR-body section in `branch-output.ts`.

export interface RuleOverridesPanelProps {
  projectPath: string
  runId: string | null
}

export function RuleOverridesPanel({ projectPath, runId }: RuleOverridesPanelProps): React.JSX.Element | null {
  const [overrides, setOverrides] = React.useState<RuleOverride[]>([])

  React.useEffect(() => {
    if (runId == null) {
      setOverrides([])
      return
    }
    let cancelled = false
    window.shopfloor.ruleOverrides
      .listForRun(projectPath, runId)
      .then((result) => {
        if (!cancelled) setOverrides(result)
      })
      .catch(() => {
        // Best-effort display surface — a failed fetch just leaves the
        // panel empty (rendered as nothing) rather than showing an error.
        if (!cancelled) setOverrides([])
      })
    return () => {
      cancelled = true
    }
  }, [projectPath, runId])

  if (overrides.length === 0) return null

  return (
    <div
      data-testid="rule-overrides-panel"
      style={{
        padding: '8px 12px',
        border: '1px solid var(--color-border, #414b4f)',
        borderRadius: 'var(--radius-md, 4px)',
        display: 'flex',
        flexDirection: 'column',
        gap: 6
      }}
    >
      <h2
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: 'var(--color-text-faint, #9eabaf)',
          margin: 0
        }}
      >
        Rule overrides
      </h2>
      {overrides.map((o) => (
        <div key={o.id} data-testid={`rule-override-${o.id}`} style={{ fontSize: 12 }}>
          <span style={{ fontFamily: 'var(--font-mono, monospace)' }}>{o.ruleId}</span>
          {' at '}
          <span style={{ fontFamily: 'var(--font-mono, monospace)' }}>{o.nodeId}</span>
          {' — overridden by '}
          {o.overriddenBy}
          <div style={{ color: 'var(--color-text-faint, #9eabaf)', marginTop: 1 }}>{o.reason}</div>
        </div>
      ))}
    </div>
  )
}
