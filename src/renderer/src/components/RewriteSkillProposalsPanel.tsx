import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@components/ui/Button'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import type { RewriteSkillProposal } from '@shared/ipc-types'

function Content({ label, text }: { label: string; text: string }): React.JSX.Element {
  return (
    <div className="min-w-0 flex-1">
      <h4 className="mb-1 text-xs text-text-muted">{label}</h4>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-text">{text}</pre>
    </div>
  )
}

/** The better skills that low grades led to. Nothing is written before a person accepts one. */
export function RewriteSkillProposalsPanel({ projectPath, projectId }: { projectPath: string; projectId: string }): React.JSX.Element {
  const navigate = useNavigate()
  const [pending, setPending] = React.useState<RewriteSkillProposal[]>([])
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)

  const refresh = React.useCallback(async () => {
    try {
      const all = await window.shopfloor.rewriteSkillProposals.list(projectPath, projectId)
      setPending(all.filter((proposal) => proposal.status === 'pending'))
    } catch (err) {
      setError(errorReason(err, 'The better skills could not be read'))
    }
  }, [projectPath, projectId])

  React.useEffect(() => {
    void refresh()
    return window.shopfloor.rewriteSkillProposals.onCreated(() => void refresh())
  }, [refresh])

  async function answer(id: string, how: 'approve' | 'reject'): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const { tryingAgain } = await window.shopfloor.rewriteSkillProposals[how](projectPath, id)
      if (tryingAgain) {
        toast.success('Trying the task again', { action: { label: 'Open', onClick: () => void navigate(`/projects/${projectId}/tasks`) } })
      }
    } catch (err) {
      setError(errorReason(err, 'Your answer could not be saved'))
    } finally {
      setBusy(false)
      void refresh()
    }
  }

  return (
    <>
      {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
      {pending.length > 0 && (
        <section aria-label="Better skills" data-testid="rewrite-skill-proposals-panel">
          <h2 className="mb-2 text-sm font-semibold text-text">Better skills</h2>
          <ul className="divide-y divide-border border-y border-border">
            {pending.map((proposal) => (
              <li key={proposal.id} aria-label={proposal.dimension} className="py-3">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-medium text-text">{proposal.dimension}</h3>
                    <p className="text-xs text-text-muted">{proposal.rationale}</p>
                  </div>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void answer(proposal.id, 'reject')}>
                    Reject
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => void answer(proposal.id, 'approve')}>
                    {proposal.retry ? 'Accept and try again' : 'Accept'}
                  </Button>
                </div>
                <div className="mt-3 flex gap-6">
                  {proposal.oldContent != null && <Content label="Now" text={proposal.oldContent} />}
                  <Content label={proposal.oldContent != null ? 'Better' : 'New'} text={proposal.newContent} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
