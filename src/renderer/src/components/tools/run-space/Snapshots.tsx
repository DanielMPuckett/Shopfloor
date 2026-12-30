import * as React from 'react'
import { MoreHorizontal } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@components/ui/DropdownMenu'
import { Input } from '@components/ui/Input'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { relativeTime } from '@renderer/lib/relative-time'
import type { SnapshotChanges, SnapshotInfo } from '@shared/run-space'

const MOST_SHOWN = 100

function Files({ title, files, project }: { title: string; files: string[]; project: string }): React.JSX.Element | null {
  if (files.length === 0) return null
  return (
    <section aria-label={title} className="mt-4">
      <h3 className="text-sm font-semibold">{title} ({files.length})</h3>
      <ul className="mt-1 max-h-40 overflow-y-auto font-mono text-xs text-text-muted">
        {files.slice(0, MOST_SHOWN).map((file) => <li key={file} className="break-all">{file.startsWith(project) ? file.slice(project.length + 1) : file}</li>)}
        {files.length > MOST_SHOWN && <li>And {files.length - MOST_SHOWN} more</li>}
      </ul>
    </section>
  )
}

export interface SnapshotsProps {
  project: { id: string; path: string }
  snapshots: SnapshotInfo[]
  /** While a command runs, the files are still changing. */
  disabled: boolean
  onChanged: () => Promise<void>
}

/** The project's files as they were, to go back to after trying something. */
export function Snapshots({ project, snapshots, disabled, onChanged }: SnapshotsProps): React.JSX.Element {
  const api = window.shopfloor.runSpace
  const [name, setName] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [asking, setAsking] = React.useState<{ what: 'restore' | 'delete'; name: string; changes?: SnapshotChanges } | null>(null)

  async function change(work: () => Promise<unknown>, done: string, failed: string): Promise<void> {
    setBusy(true)
    try {
      await work()
      toast.success(done)
      setAsking(null)
      await onChanged()
    } catch (err) {
      toast.error(failed, { description: errorReason(err, 'Please try again.') })
    } finally {
      setBusy(false)
    }
  }

  async function askRestore(snapshot: string): Promise<void> {
    setAsking({ what: 'restore', name: snapshot })
    try {
      const changes = await api.compareSnapshot(project.id, snapshot)
      setAsking((now) => (now?.what === 'restore' && now.name === snapshot ? { ...now, changes } : now))
    } catch (err) {
      setAsking(null)
      toast.error('The snapshot could not be read', { description: errorReason(err, 'Please try again.') })
    }
  }

  const changes = asking?.changes
  const same = changes != null && changes.deleted.length + changes.restored.length === 0
  return (
    <section aria-label="Snapshots" className="border-t border-border">
      <h2 className="px-5 pb-2 pt-4 text-lg font-bold">Snapshots</h2>
      <form
        className="flex items-end gap-2 px-5 pb-3"
        onSubmit={(event) => {
          event.preventDefault()
          void change(async () => {
            await api.saveSnapshot(project.id, name.trim())
            setName('')
          }, 'Snapshot saved', 'The snapshot could not be saved')
        }}
      >
        <div className="min-w-0 flex-1"><Input aria-label="Name of the new snapshot" placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} /></div>
        <Button type="submit" variant="secondary" loading={busy && asking == null} disabled={disabled || busy || name.trim() === ''}>Save</Button>
      </form>
      <ul className="divide-y divide-border">
        {snapshots.map((snapshot) => (
          <li key={snapshot.id} aria-label={snapshot.name} className="flex items-center gap-2 py-2 pl-5 pr-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm" title={snapshot.name}>{snapshot.name}</p>
              <p className="text-xs text-text-muted">{relativeTime(Date.parse(snapshot.at))}</p>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="ghost" disabled={disabled || busy} aria-label={`Actions for ${snapshot.name}`}><MoreHorizontal size={16} /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => void askRestore(snapshot.name)}>Go back to it…</DropdownMenuItem>
                <DropdownMenuItem destructive onSelect={() => setAsking({ what: 'delete', name: snapshot.name })}>Delete…</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))}
      </ul>
      <Dialog open={asking != null} onOpenChange={(open) => { if (!open && !busy) setAsking(null) }}>
        {asking?.what === 'restore' && (
          <DialogContent
            title={`Go back to "${asking.name}"?`}
            footer={
              <>
                <Button variant="ghost" disabled={busy} onClick={() => setAsking(null)}>Cancel</Button>
                <Button variant="destructive" loading={busy} disabled={busy || changes == null || same} onClick={() => void change(() => api.restoreSnapshot(project.id, asking.name), 'The files are back as they were', 'Going back did not work')}>Go back</Button>
              </>
            }
          >
            {changes == null ? (
              <p role="status" className="text-sm text-text-muted">Comparing the files…</p>
            ) : same ? (
              <p className="text-sm">Nothing has changed since then.</p>
            ) : (
              <>
                <p className="text-sm">This removes every change since then, also your own. Commits stay.</p>
                <Files title="Deleted, because they are new" files={changes.deleted} project={project.path} />
                <Files title="Put back as they were" files={changes.restored} project={project.path} />
              </>
            )}
          </DialogContent>
        )}
        {asking?.what === 'delete' && (
          <DialogContent
            size="sm"
            title={`Delete "${asking.name}"?`}
            footer={
              <>
                <Button variant="ghost" disabled={busy} onClick={() => setAsking(null)}>Cancel</Button>
                <Button variant="destructive" loading={busy} disabled={busy} onClick={() => void change(() => api.deleteSnapshot(project.id, asking.name), 'Snapshot deleted', 'The snapshot could not be deleted')}>Delete</Button>
              </>
            }
          >
            <p className="text-sm">You can’t go back to it any more. Your files stay as they are.</p>
          </DialogContent>
        )}
      </Dialog>
    </section>
  )
}
