import * as React from 'react'
import { FolderOpen, Plus } from 'lucide-react'
import type { Project } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { errorReason } from '@renderer/lib/error-reason'
import { useAppStore } from '@stores/appStore'

/** Asks once which project the tasks of a course are about. Takes the place of the first task. */
export function RealProjectPicker({ onChoose }: { onChoose: (projectId: string) => void | Promise<void> }): React.JSX.Element {
  const setAllProjects = useAppStore((s) => s.setProjects)
  const [projects, setProjects] = React.useState<Project[]>([])
  const [making, setMaking] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    window.shopfloor.projects
      .list()
      .then(setProjects)
      .catch((err: unknown) => setError(errorReason(err, 'Your projects could not be read.')))
  }, [])

  async function makePractice(): Promise<void> {
    setMaking(true)
    setError(null)
    try {
      const { id } = await window.shopfloor.projects.createPractice()
      setAllProjects(await window.shopfloor.projects.list())
      await onChoose(id)
    } catch (err) {
      setError(errorReason(err, 'The practice project could not be made.'))
      setMaking(false)
    }
  }

  async function use(id: string): Promise<void> {
    try {
      await onChoose(id)
    } catch (err) {
      setError(errorReason(err, 'The project could not be chosen.'))
    }
  }

  return (
    <section aria-label="Choose a project" className="flex flex-col items-start gap-3 text-sm text-text">
      <p>You do this task in a project. A practice project is a new folder in your documents, so nothing of yours is changed.</p>
      <Button size="sm" leftIcon={<Plus size={14} />} loading={making} disabled={making} onClick={() => void makePractice()}>
        Make a practice project
      </Button>
      {error != null && <p role="alert" className="text-error">{error}</p>}
      {projects.length > 0 && (
        <>
          <p className="text-text-muted">Or use one of yours:</p>
          <ul className="flex flex-wrap gap-2">
            {projects.map((p) => (
              <li key={p.id}>
                <Button size="sm" variant="outline" leftIcon={<FolderOpen size={14} />} disabled={making} onClick={() => void use(p.id)}>{p.name}</Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
