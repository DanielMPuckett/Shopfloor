import * as React from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { LIBRARY_KINDS, type LibraryKindId } from '@shared/library/kinds'
import { ToolLibrary } from '@components/library/ToolLibrary'
import { Button } from '@components/ui/Button'
import { Select } from '@components/ui/Select'
import { useAppStore } from '@stores/appStore'

const NO_PROJECT = 'none'

/** The library of one tool, outside that tool. */
export function ToolLibraryPage(): React.JSX.Element {
  const { kind = '' } = useParams<{ kind: string }>()
  const navigate = useNavigate()
  const { projects, activeProjectId } = useAppStore()
  const [chosen, setChosen] = React.useState<string | null>(null)
  const projectId = chosen ?? (projects.find((p) => p.id === activeProjectId) ?? projects.at(0))?.id ?? NO_PROJECT
  if (!Object.hasOwn(LIBRARY_KINDS, kind)) return <p className="p-6 text-sm text-text-muted">There is no such library.</p>
  return (
    <ToolLibrary
      // Nothing that is open belongs to another project
      key={`${kind} ${projectId}`}
      kind={kind as LibraryKindId}
      projectId={projectId === NO_PROJECT ? undefined : projectId}
      actions={
        <>
          <Button size="sm" variant="ghost" onClick={() => navigate('/library')}>Back to Library</Button>
          {projects.length > 0 && <Select className="w-48" ariaLabel="Project" value={projectId} onValueChange={setChosen} options={projects.map((p) => ({ value: p.id, label: p.name }))} />}
        </>
      }
    />
  )
}
