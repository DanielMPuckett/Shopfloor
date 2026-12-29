import * as React from 'react'
import type { LibraryItem, LibraryItemInProject, LocalLibraryCopy } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { StateLabel } from '@components/ui/StateLabel'
import { errorReason } from '@renderer/lib/error-reason'
import { DiffLines } from './DiffLines'
import { computeLineDiff } from './lineDiff'

interface Update {
  project: LibraryItemInProject
  copy: LocalLibraryCopy
}

function UpdateDialog({ item, update, onUpdated, onClose }: { item: LibraryItem; update: Update; onUpdated: () => void; onClose: () => void }): React.JSX.Element {
  const { project, copy } = update
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function take(): Promise<void> {
    setSaving(true)
    try {
      await window.shopfloor.library.takeNewVersion(project.projectPath, copy, item.version)
      onUpdated()
    } catch (err) {
      setError(errorReason(err, 'The copy could not be updated.'))
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        size="lg"
        title={`Update ${item.name} in ${project.projectName}`}
        description={`Version ${copy.originVersion} to version ${item.version}`}
        footer={<Button loading={saving} disabled={saving} onClick={() => void take()}>Update copy</Button>}
      >
        <div className="flex flex-col gap-3">
          {copy.isDirty && <StateLabel state="needs-you" className="whitespace-normal text-sm">This replaces what was changed in {project.projectName}</StateLabel>}
          <DiffLines lines={computeLineDiff(copy.content, item.content)} />
          {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function CopyState({ item, copy }: { item: LibraryItem; copy: LocalLibraryCopy }): React.JSX.Element {
  return (
    <span className="flex flex-wrap gap-x-4">
      {copy.originVersion < item.version && <StateLabel state="needs-you">Newer version available</StateLabel>}
      {copy.isDirty && <span className="text-text-muted">Changed here</span>}
      {copy.originVersion === item.version && !copy.isDirty && <StateLabel state="done">Up to date</StateLabel>}
    </span>
  )
}

export interface ItemProjectsProps {
  item: LibraryItem
  onOpenCopy: (project: LibraryItemInProject, copy: LocalLibraryCopy) => void
}

/** Which projects have a copy of an item, and what can be done about it. */
export function ItemProjects({ item, onOpenCopy }: ItemProjectsProps): React.JSX.Element {
  const [projects, setProjects] = React.useState<LibraryItemInProject[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [update, setUpdate] = React.useState<Update | null>(null)

  const load = React.useCallback(async (): Promise<void> => {
    try {
      setProjects(await window.shopfloor.library.listProjects(item.id))
    } catch (err) {
      setError(errorReason(err, 'The projects could not be read.'))
    }
  }, [item.id])
  React.useEffect(() => void load(), [load])

  async function add(project: LibraryItemInProject): Promise<void> {
    setBusy(project.projectId)
    setError(null)
    try {
      await window.shopfloor.library.copyItemIntoProject(project.projectPath, item.id)
      await load()
    } catch (err) {
      setError(errorReason(err, `${item.name} could not be added to ${project.projectName}.`))
    }
    setBusy(null)
  }

  return (
    <section aria-label="Projects" className="border-t border-border pt-4 text-sm">
      <h3 className="mb-1 font-semibold text-text">Projects</h3>
      {error != null && <p role="alert" className="text-error">{error}</p>}
      {projects?.length === 0 && <p className="text-text-muted">No projects yet.</p>}
      <ul className="divide-y divide-border">
        {projects?.map((project) => {
          const { projectId, projectName, copy, problem } = project
          return (
            <li key={projectId} aria-label={projectName} className="flex min-h-12 items-center gap-3 py-2">
              <span className="w-48 truncate font-medium text-text">{projectName}</span>
              <span className="min-w-0 flex-1">
                {problem != null ? <span className="text-error">{problem}</span> : copy != null && <CopyState item={item} copy={copy} />}
              </span>
              {copy != null && copy.originVersion < item.version && (
                <Button size="sm" variant="outline" onClick={() => setUpdate({ project, copy })}>See changes</Button>
              )}
              {copy != null && <Button size="sm" variant="ghost" onClick={() => onOpenCopy(project, copy)}>Open copy</Button>}
              {copy == null && problem == null && (
                <Button size="sm" variant="outline" disabled={busy != null} loading={busy === projectId} onClick={() => void add(project)}>
                  Add to project
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {update != null && (
        <UpdateDialog
          item={item}
          update={update}
          onClose={() => setUpdate(null)}
          onUpdated={() => {
            setUpdate(null)
            void load()
          }}
        />
      )}
    </section>
  )
}
