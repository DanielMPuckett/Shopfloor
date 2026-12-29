import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import type { RunExercise } from '@shared/ipc-types'
import { StateLabel } from '@components/ui/StateLabel'
import { errorReason } from '@renderer/lib/error-reason'
import { relativeTime } from '@renderer/lib/relative-time'
import { useAppStore } from '@stores/appStore'

/** Every exercise that was opened from a run, to go on with or look at again. */
export function Exercises(): React.JSX.Element {
  const navigate = useNavigate()
  const projects = useAppStore((s) => s.projects)
  const [exercises, setExercises] = React.useState<RunExercise[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    window.shopfloor.exercises.list().then(setExercises, (err: unknown) => setError(errorReason(err, 'The exercises could not be read.')))
  }, [])

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-border px-6 py-3">
        <h1 className="text-lg font-bold text-text">Exercises</h1>
      </header>
      {error != null && <p role="alert" className="p-6 text-sm text-error">{error}</p>}
      {exercises?.length === 0 && <p className="p-6 text-sm text-text-muted">None yet. You can open one from a finished run.</p>}
      <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
        {exercises?.map(({ id, title, projectId, runId, createdAt, completed }) => {
          const project = projects.find((p) => p.id === projectId)
          return (
            <li key={id}>
              <button
                type="button"
                disabled={project == null}
                onClick={() => navigate(`/projects/${projectId}/runs/${runId}/exercise`)}
                className="flex w-full items-center gap-4 px-6 py-3 text-left text-sm enabled:hover:bg-bg-raised"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-text">{title}</span>
                  <span className="block truncate text-text-muted">{project?.name ?? 'This project was removed'}, {relativeTime(createdAt)}</span>
                </span>
                {completed && <StateLabel state="done" />}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
