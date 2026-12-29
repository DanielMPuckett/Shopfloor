import * as React from 'react'
import { FieldRow } from '@components/pipeline/FieldRow'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { Input } from '@components/ui/Input'
import { Textarea } from '@components/ui/Textarea'
import { REPOSITORY, reportText, reportUrl } from '@renderer/lib/problem-report'

/** Writes a GitHub issue with the person, who sends it themselves in the browser. */
export function ReportProblemDialog({ version, system, onClose }: { version: string; system: string; onClose: () => void }): React.JSX.Element {
  const [title, setTitle] = React.useState('')
  const [details, setDetails] = React.useState('')
  const report = { title, details, version, system }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        title="Report a problem"
        description="This opens a GitHub issue in your browser, filled in. Nothing is sent until you send it there, and you need a GitHub account."
        footer={
          <>
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button
              disabled={title.trim() === ''}
              onClick={() => {
                window.open(reportUrl(report), '_blank')
                onClose()
              }}
            >
              Open on GitHub
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 text-sm">
          <FieldRow label="What went wrong, in one sentence">
            <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </FieldRow>
          <FieldRow label="What you did, and what you expected">
            {/* GitHub refuses an address that is much longer */}
            <Textarea value={details} maxLength={2000} onChange={(e) => setDetails(e.target.value)} />
          </FieldRow>
          <section aria-label="What the issue will say">
            <h3 className="mb-1 text-text-muted">What the issue will say</h3>
            <pre className="whitespace-pre-wrap bg-floor p-3 font-mono text-xs text-text">{reportText(report)}</pre>
          </section>
          <p className="text-text-muted">
            Everyone can read it, so leave out keys and private code. For a security problem, use a{' '}
            <a className="text-text underline" href={`${REPOSITORY}/security/advisories/new`} target="_blank" rel="noreferrer">private report</a>.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
