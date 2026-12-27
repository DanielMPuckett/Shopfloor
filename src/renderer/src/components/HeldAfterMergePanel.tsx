import * as React from 'react'
import type { MergedRunSummary, PendingMergeAttributionSuggestion } from '@shared/ipc-types'

// M5-02: two distinct "held after merge" paths, both surfaced here —
// (1) the manual "flag this merged PR as reverted/fixed later" action
// (immediate, no confirm step) against the list of merged runs, and
// (2) the git-blame-derived *suggested* path's confirm/reject queue, which
// never counts toward anything until the developer explicitly confirms it
// (spec AC #3) — rejecting discards it outright.
//
// Pattern follows `GradeHistory.tsx`'s "pending notifications" list
// (fetch-on-mount, per-row action button, list shrinks as items resolve) —
// the established "pending item needing developer action" precedent in this
// codebase.

export interface HeldAfterMergePanelProps {
  projectPath: string
}

export function HeldAfterMergePanel({ projectPath }: HeldAfterMergePanelProps): React.JSX.Element {
  const [mergedRuns, setMergedRuns] = React.useState<MergedRunSummary[]>([])
  const [pending, setPending] = React.useState<PendingMergeAttributionSuggestion[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)

  const refresh = React.useCallback(() => {
    setLoading(true)
    setError(null)
    Promise.all([window.shopfloor.runs.listMerged(projectPath), window.shopfloor.heldAfterMerge.listPending(projectPath)])
      .then(([runs, suggestions]) => {
        setMergedRuns(runs)
        setPending(suggestions)
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Failed to load held-after-merge status')
      })
      .finally(() => setLoading(false))
  }, [projectPath])

  React.useEffect(() => {
    refresh()
  }, [refresh])

  async function handleFlagManually(runId: string): Promise<void> {
    setBusyId(runId)
    try {
      await window.shopfloor.runs.flagHeldAfterMerge(projectPath, runId)
      refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to flag this run')
    } finally {
      setBusyId(null)
    }
  }

  async function handleConfirm(id: string): Promise<void> {
    setBusyId(id)
    try {
      await window.shopfloor.heldAfterMerge.confirm(projectPath, id)
      refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm this suggestion')
    } finally {
      setBusyId(null)
    }
  }

  async function handleReject(id: string): Promise<void> {
    setBusyId(id)
    try {
      // Rejecting only updates this row's status to 'rejected' — it is kept
      // for audit but excluded from every metric read path from this point
      // on (see held-after-merge.ts's isHeldAfterMerge). Nothing else needs
      // to change for the rejection to "count" as discarded.
      await window.shopfloor.heldAfterMerge.reject(projectPath, id)
      refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reject this suggestion')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div style={{ padding: 16, color: 'var(--color-text, #e9ece7)' }}>
      {error != null && (
        <p role="alert" style={{ fontSize: 12.5, color: 'var(--color-error, #e4572e)', marginBottom: 10 }}>
          {error}
        </p>
      )}

      {pending.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <h2
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'var(--color-text-faint, #9eabaf)',
              marginBottom: 8
            }}
          >
            Pending attribution suggestions
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {pending.map((s) => (
              <div
                key={s.id}
                data-testid={`held-after-merge-suggestion-${s.id}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 12px',
                  border: '1px solid var(--color-border, #414b4f)',
                  borderRadius: 'var(--radius-md, 4px)'
                }}
              >
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{s.taskTitle}</div>
                  <div style={{ fontSize: 11, color: 'var(--color-text-faint, #9eabaf)', marginTop: 2 }}>
                    {s.rationale}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    data-testid={`held-after-merge-confirm-${s.id}`}
                    disabled={busyId === s.id}
                    onClick={(): void => {
                      void handleConfirm(s.id)
                    }}
                    style={{
                      padding: '5px 12px',
                      fontSize: 12,
                      fontWeight: 600,
                      borderRadius: 'var(--radius-md, 4px)',
                      border: 'none',
                      background: 'var(--color-success, #4fb3a9)',
                      color: '#17211f',
                      cursor: busyId === s.id ? 'not-allowed' : 'pointer'
                    }}
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    data-testid={`held-after-merge-reject-${s.id}`}
                    disabled={busyId === s.id}
                    onClick={(): void => {
                      void handleReject(s.id)
                    }}
                    style={{
                      padding: '5px 12px',
                      fontSize: 12,
                      fontWeight: 600,
                      borderRadius: 'var(--radius-md, 4px)',
                      border: '1px solid var(--color-border, #414b4f)',
                      background: 'transparent',
                      color: 'var(--color-text-muted, #9eabaf)',
                      cursor: busyId === s.id ? 'not-allowed' : 'pointer'
                    }}
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <h2
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: 'var(--color-text-faint, #9eabaf)',
          marginBottom: 8
        }}
      >
        Merged runs
      </h2>
      {loading && <p style={{ fontSize: 12.5, color: 'var(--color-text-faint, #9eabaf)' }}>Loading…</p>}
      {!loading && mergedRuns.length === 0 && (
        <p style={{ fontSize: 12.5, color: 'var(--color-text-faint, #9eabaf)' }}>No merged runs yet.</p>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {mergedRuns.map((run) => {
          const manuallyFlagged = run.flags.some((f) => f.source === 'manual')
          return (
            <div
              key={run.runId}
              data-testid={`merged-run-${run.runId}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 12px',
                border: '1px solid var(--color-border, #414b4f)',
                borderRadius: 'var(--radius-md, 4px)'
              }}
            >
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{run.taskTitle}</div>
                <div
                  style={{
                    fontSize: 11,
                    color: 'var(--color-text-faint, #9eabaf)',
                    marginTop: 2,
                    fontFamily: 'var(--font-mono, monospace)'
                  }}
                >
                  {run.mergeCommitSha.slice(0, 8)}
                  {manuallyFlagged ? ' · held after merge' : ''}
                </div>
              </div>
              <button
                type="button"
                data-testid={`flag-held-after-merge-${run.runId}`}
                disabled={manuallyFlagged || busyId === run.runId}
                onClick={(): void => {
                  void handleFlagManually(run.runId)
                }}
                style={{
                  padding: '5px 12px',
                  fontSize: 12,
                  fontWeight: 600,
                  borderRadius: 'var(--radius-md, 4px)',
                  border: '1px solid var(--color-border, #414b4f)',
                  background: 'transparent',
                  color: manuallyFlagged ? 'var(--color-text-faint, #9eabaf)' : 'var(--color-text-muted, #9eabaf)',
                  cursor: manuallyFlagged || busyId === run.runId ? 'not-allowed' : 'pointer',
                  opacity: manuallyFlagged ? 0.6 : 1
                }}
              >
                {manuallyFlagged ? 'Flagged as reverted' : 'Flag as reverted'}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
