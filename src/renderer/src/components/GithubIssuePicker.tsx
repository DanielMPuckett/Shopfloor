import * as React from 'react'
import { Github } from 'lucide-react'
import { Dialog, DialogTrigger, DialogContent } from '@components/ui/Dialog'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { Select } from '@components/ui/Select'
import { errorReason } from '@renderer/lib/error-reason'
import type { GithubIssueSummary } from '@shared/ipc-types'

const TYPING_PAUSE_MS = 300
// The select has no empty value
const ANY = 'any'

interface GithubIssuePickerProps {
  projectPath: string
  onIssueSelected: (issue: GithubIssueSummary) => void
}

/** Finds an open issue of the project's repository to make a task from. */
export function GithubIssuePicker({ projectPath, onIssueSelected }: GithubIssuePickerProps): React.JSX.Element {
  const [open, setOpen] = React.useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" type="button">
          <Github size={14} className="mr-1.5" aria-hidden="true" />
          From GitHub issue
        </Button>
      </DialogTrigger>
      <DialogContent title="Import a GitHub Issue" size="md">
        <IssueSearch
          projectPath={projectPath}
          onSelect={(issue) => {
            onIssueSelected(issue)
            setOpen(false)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

function IssueSearch({ projectPath, onSelect }: { projectPath: string; onSelect: (issue: GithubIssueSummary) => void }): React.JSX.Element {
  const [text, setText] = React.useState('')
  const [label, setLabel] = React.useState(ANY)
  const [labels, setLabels] = React.useState<string[]>([])
  const [issues, setIssues] = React.useState<GithubIssueSummary[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const filtered = text.trim() !== '' || label !== ANY

  React.useEffect(() => {
    // Without them the search by text still works, and the issues say what is wrong
    window.shopfloor.github.listLabels(projectPath).then(setLabels, () => setLabels([]))
  }, [projectPath])

  React.useEffect(() => {
    let changed = false
    const search = (): void => {
      window.shopfloor.github.listIssues(projectPath, { text, label: label === ANY ? '' : label }).then(
        (found) => {
          if (changed) return
          setIssues(found)
          setError(null)
        },
        (err: unknown) => {
          if (!changed) setError(errorReason(err, 'The issues could not be read.'))
        }
      )
    }
    const timer = setTimeout(search, text === '' ? 0 : TYPING_PAUSE_MS)
    return () => {
      changed = true
      clearTimeout(timer)
    }
  }, [projectPath, text, label])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <Input type="search" aria-label="Search issues" placeholder="Search" autoFocus value={text} onChange={(event) => setText(event.target.value)} onClear={() => setText('')} />
        </div>
        {labels.length > 0 && (
          <Select ariaLabel="Label" value={label} onValueChange={setLabel} options={[{ value: ANY, label: 'Any label' }, ...labels.map((name) => ({ value: name, label: name }))]} />
        )}
      </div>

      {error != null ? (
        <p role="alert" className="text-sm text-error">{error}</p>
      ) : issues == null ? (
        <p className="text-sm text-text-muted">Loading issues…</p>
      ) : issues.length === 0 ? (
        <p className="text-sm text-text-muted">{filtered ? 'No open issue matches.' : 'No open issues.'}</p>
      ) : (
        <ul aria-label="Issues" className="max-h-96 divide-y divide-border overflow-y-auto border-y border-border">
          {issues.map((issue) => (
            <li key={issue.number}>
              <button type="button" data-testid={`github-issue-${issue.number}`} onClick={() => onSelect(issue)} className="block w-full px-2 py-2.5 text-left hover:bg-bg-raised">
                <span className="block text-sm font-medium text-text">#{issue.number} {issue.title}</span>
                {issue.labels.length > 0 && <span className="block text-xs text-text-muted">{issue.labels.join(', ')}</span>}
                {issue.body !== '' && <span className="block truncate text-xs text-text-muted">{issue.body}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
