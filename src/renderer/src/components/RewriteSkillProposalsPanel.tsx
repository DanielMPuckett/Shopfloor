import * as React from 'react'
import type { RewriteSkillProposal } from '@shared/ipc-types'

// M5-10: the `rewrite_skill` approval-gate queue. `trigger-orchestrator.ts`
// no longer writes `SKILL.md` directly when a dimension crosses
// `trigger_rewrite_below` with `rewrite_skill` in `on_trigger` — it creates a
// pending proposal here instead. Approving writes the file; rejecting
// discards it without writing anything.
//
// Follows `HeldAfterMergePanel.tsx`'s "pending item needing developer
// action" pattern (itself modeled on `GradeHistory.tsx`'s pending
// notifications list) — fetch-on-mount, per-row action, list shrinks as
// items resolve. Old/new content is shown side-by-side; no diff viewer, per
// the handoff ("a simple diff or side-by-side is enough").

export interface RewriteSkillProposalsPanelProps {
  projectPath: string
  projectId: string
}

function ContentColumn({ label, content }: { label: string; content: string | null }): React.JSX.Element {
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div
        style={{
          fontSize: 10,
          fontWeight: 700,
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          color: 'var(--color-text-faint, #9eabaf)',
          marginBottom: 4
        }}
      >
        {label}
      </div>
      <pre
        style={{
          fontSize: 11.5,
          fontFamily: 'var(--font-mono, monospace)',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          background: 'var(--color-bg, #10171a)',
          border: '1px solid var(--color-border, #414b4f)',
          borderRadius: 'var(--radius-md, 4px)',
          padding: 8,
          margin: 0,
          maxHeight: 200,
          overflow: 'auto'
        }}
      >
        {content ?? '(no existing skill file)'}
      </pre>
    </div>
  )
}

export function RewriteSkillProposalsPanel({
  projectPath,
  projectId
}: RewriteSkillProposalsPanelProps): React.JSX.Element {
  const [proposals, setProposals] = React.useState<RewriteSkillProposal[]>([])
  const [error, setError] = React.useState<string | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)

  const refresh = React.useCallback(() => {
    setError(null)
    window.shopfloor.rewriteSkillProposals
      .list(projectPath, projectId)
      .then(setProposals)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Failed to load rewrite proposals')
      })
  }, [projectPath, projectId])

  React.useEffect(() => {
    refresh()
  }, [refresh])

  React.useEffect(() => {
    const unsub = window.shopfloor.rewriteSkillProposals.onCreated(() => refresh())
    return unsub
  }, [refresh])

  async function handleApprove(id: string): Promise<void> {
    setBusyId(id)
    try {
      await window.shopfloor.rewriteSkillProposals.approve(projectPath, id)
      refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve this proposal')
    } finally {
      setBusyId(null)
    }
  }

  async function handleReject(id: string): Promise<void> {
    setBusyId(id)
    try {
      await window.shopfloor.rewriteSkillProposals.reject(projectPath, id)
      refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reject this proposal')
    } finally {
      setBusyId(null)
    }
  }

  const pending = proposals.filter((p) => p.status === 'pending')

  if (pending.length === 0) return <></>

  return (
    <div data-testid="rewrite-skill-proposals-panel">
      {error != null && (
        <p role="alert" style={{ fontSize: 12.5, color: 'var(--color-error, #e4572e)', marginBottom: 10 }}>
          {error}
        </p>
      )}
      <h2 className="text-xs font-bold tracking-widest text-text-faint mb-2">
        PENDING SKILL REWRITE PROPOSALS
      </h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {pending.map((proposal) => (
          <div
            key={proposal.id}
            data-testid={`rewrite-proposal-${proposal.id}`}
            style={{
              border: '1px solid var(--color-border, #414b4f)',
              borderRadius: 'var(--radius-md, 4px)',
              padding: 12
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{proposal.dimension}</div>
                <div style={{ fontSize: 11, color: 'var(--color-text-faint, #9eabaf)', marginTop: 2 }}>
                  {proposal.rationale}
                </div>
                <div
                  style={{
                    fontSize: 10.5,
                    color: 'var(--color-text-faint, #9eabaf)',
                    marginTop: 4,
                    fontFamily: 'var(--font-mono, monospace)'
                  }}
                >
                  {proposal.targetPath}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                <button
                  type="button"
                  data-testid={`rewrite-proposal-approve-${proposal.id}`}
                  disabled={busyId === proposal.id}
                  onClick={(): void => {
                    void handleApprove(proposal.id)
                  }}
                  style={{
                    padding: '5px 12px',
                    fontSize: 12,
                    fontWeight: 600,
                    borderRadius: 'var(--radius-md, 4px)',
                    border: 'none',
                    background: 'var(--color-success, #4fb3a9)',
                    color: '#17211f',
                    cursor: busyId === proposal.id ? 'not-allowed' : 'pointer'
                  }}
                >
                  Approve
                </button>
                <button
                  type="button"
                  data-testid={`rewrite-proposal-reject-${proposal.id}`}
                  disabled={busyId === proposal.id}
                  onClick={(): void => {
                    void handleReject(proposal.id)
                  }}
                  style={{
                    padding: '5px 12px',
                    fontSize: 12,
                    fontWeight: 600,
                    borderRadius: 'var(--radius-md, 4px)',
                    border: '1px solid var(--color-border, #414b4f)',
                    background: 'transparent',
                    color: 'var(--color-text-muted, #9eabaf)',
                    cursor: busyId === proposal.id ? 'not-allowed' : 'pointer'
                  }}
                >
                  Reject
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
              <ContentColumn label="Current" content={proposal.oldContent} />
              <ContentColumn label="Proposed" content={proposal.newContent} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
