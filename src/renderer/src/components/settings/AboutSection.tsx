import * as React from 'react'
import type { UpdateCheckResult } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { errorReason } from '@renderer/lib/error-reason'
import { LicensesDialog } from './LicensesDialog'
import { ReportProblemDialog } from './ReportProblemDialog'

const WORKS = [
  'Projects, tasks and boards, new or from a folder or GitHub',
  'Pipelines that run Claude Code, Codex, Grok Build and Ollama on a copy of your project',
  'Checks, rules and approvals in a pipeline',
  'Review of the changes, and pull requests on GitHub',
  'Courses, and a builder to make your own'
]
const NOT_YET = [
  'The tools for electrical engineering, security, IT and mobile development',
  'Anything the list above leaves out. Parts of the app can still change or break'
]

type Update =
  | { kind: 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' }
  | { kind: 'available'; version: string }
  | { kind: 'failed'; reason: string }

function Updates(): React.JSX.Element {
  const [update, setUpdate] = React.useState<Update>({ kind: 'idle' })
  const { updater } = window.shopfloor

  React.useEffect(() => window.shopfloor.updater.onDownloaded(() => setUpdate({ kind: 'ready' })), [])

  async function check(): Promise<void> {
    setUpdate({ kind: 'checking' })
    try {
      const result: UpdateCheckResult = await updater.check()
      setUpdate(result.available ? { kind: 'available', version: result.latestVersion } : { kind: 'latest' })
    } catch (err) {
      setUpdate({ kind: 'failed', reason: errorReason(err, 'Shopfloor could not check for updates.') })
    }
  }

  async function download(): Promise<void> {
    setUpdate({ kind: 'downloading' })
    try {
      await updater.download()
    } catch (err) {
      setUpdate({ kind: 'failed', reason: errorReason(err, 'The update could not be downloaded.') })
    }
  }

  return (
    <div className="flex items-center gap-3">
      {update.kind === 'available' ? (
        <Button variant="secondary" size="sm" onClick={() => void download()}>Download version {update.version}</Button>
      ) : update.kind === 'ready' ? (
        <Button variant="secondary" size="sm" onClick={() => void updater.install()}>Restart to update</Button>
      ) : (
        <Button variant="secondary" size="sm" disabled={update.kind === 'checking' || update.kind === 'downloading'} onClick={() => void check()}>
          Check for updates
        </Button>
      )}
      <span role="status" className="text-text-muted">
        {update.kind === 'checking' && 'Checking…'}
        {update.kind === 'latest' && 'You have the latest version.'}
        {update.kind === 'downloading' && 'Downloading…'}
      </span>
      {update.kind === 'failed' && <span role="alert" className="text-error">{update.reason}</span>}
    </div>
  )
}

function List({ title, items }: { title: string; items: string[] }): React.JSX.Element {
  return (
    <section aria-label={title}>
      <h3 className="mb-1 font-semibold text-text">{title}</h3>
      <ul className="list-disc pl-5 text-text-muted">
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </section>
  )
}

/** The version, what the preview can do, and the ways to get help. */
export function AboutSection(): React.JSX.Element {
  const [version, setVersion] = React.useState('')
  const [system, setSystem] = React.useState('')
  const [open, setOpen] = React.useState<'report' | 'licenses' | null>(null)

  React.useEffect(() => {
    void window.shopfloor.app.getVersion().then(setVersion)
    void window.shopfloor.app.getSystem().then(setSystem)
  }, [])

  return (
    <div className="flex max-w-2xl flex-1 flex-col gap-6 overflow-y-auto p-5 text-sm">
      <div>
        <h2 className="font-semibold text-text">Shopfloor {version}, an early preview</h2>
        <p className="mt-1 text-text-muted">It is not finished. Keep your projects in Git, and tell us what goes wrong.</p>
      </div>
      <Updates />
      <List title="What works" items={WORKS} />
      <List title="Not there yet" items={NOT_YET} />
      <div className="flex gap-2">
        <Button size="sm" onClick={() => setOpen('report')}>Report a problem</Button>
        <Button variant="ghost" size="sm" onClick={() => setOpen('licenses')}>Licenses</Button>
      </div>
      {open === 'report' && <ReportProblemDialog version={version} system={system} onClose={() => setOpen(null)} />}
      {open === 'licenses' && <LicensesDialog onClose={() => setOpen(null)} />}
    </div>
  )
}
