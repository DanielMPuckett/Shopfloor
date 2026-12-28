import * as React from 'react'
import { Github } from 'lucide-react'
import { Dialog, DialogTrigger, DialogContent } from '@components/ui/Dialog'
import { Button } from '@components/ui/Button'
import type { GithubIssueSummary } from '@shared/ipc-types'

interface GithubIssuePickerProps {
  projectPath: string
  onIssueSelected: (issue: GithubIssueSummary) => void
}

export function GithubIssuePicker({
  projectPath,
  onIssueSelected
}: GithubIssuePickerProps): React.JSX.Element {
  const [open, setOpen] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [issues, setIssues] = React.useState<GithubIssueSummary[]>([])

  React.useEffect(() => {
    if (!open) return
    setLoading(true)
    setError(null)
    window.shopfloor.github
      .listIssues(projectPath)
      .then(setIssues)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Failed to load GitHub issues')
      })
      .finally(() => setLoading(false))
  }, [open, projectPath])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" type="button">
          <Github size={14} style={{ marginRight: '0.375rem' }} />
          From GitHub Issue
        </Button>
      </DialogTrigger>
      <DialogContent title="Import a GitHub Issue" size="md">
        {loading && (
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>Loading issues…</p>
        )}

        {error != null && (
          <p role="alert" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-error)' }}>
            {error}
          </p>
        )}

        {!loading && error == null && issues.length === 0 && (
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
            No open issues found for this repo.
          </p>
        )}

        {!loading && error == null && issues.length > 0 && (
          <ul style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', listStyle: 'none', padding: 0, margin: 0 }}>
            {issues.map((issue) => (
              <li key={issue.number}>
                <button
                  type="button"
                  data-testid={`github-issue-${issue.number}`}
                  onClick={(): void => {
                    onIssueSelected(issue)
                    setOpen(false)
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '0.625rem 0.75rem',
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-bg-subtle)',
                    color: 'var(--color-text)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.125rem'
                  }}
                >
                  <span style={{ fontSize: 'var(--text-sm)', fontWeight: 500 }}>
                    #{issue.number} {issue.title}
                  </span>
                  {issue.body != null && issue.body !== '' && (
                    <span
                      style={{
                        fontSize: 'var(--text-xs)',
                        color: 'var(--color-text-muted)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {issue.body}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
