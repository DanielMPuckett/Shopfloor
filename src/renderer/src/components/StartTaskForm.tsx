import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@components/ui/Button'
import { Select } from '@components/ui/Select'
import { PipelineSelect } from '@components/PipelineSelect'
import { usePipelineChoice } from '@renderer/lib/use-pipeline-choice'
import { Textarea } from '@components/ui/Textarea'
import { titleFromDescription } from '@renderer/lib/task-title'
import { useChallengeGuardStore } from '@stores/challengeGuardStore'
import { useHubStore } from '@stores/hubStore'
import type { Project } from '@shared/ipc-types'

/** Electron puts the name of the call in front of the reason. */
function reasonOf(err: unknown): string {
  if (!(err instanceof Error)) return 'Could not start the task. Please try again.'
  return err.message.replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')
}

/** The Hub's task box: describe the work, pick the project, and a run starts there. */
export function StartTaskForm({ projects }: { projects: Project[] }): React.JSX.Element {
  const navigate = useNavigate()
  const guardNavigate = useChallengeGuardStore((s) => s.guardNavigate)
  const pickedProjectId = useHubStore((s) => s.taskProjectId)
  const setPickedProjectId = useHubStore((s) => s.setTaskProjectId)
  const project = projects.find((p) => p.id === pickedProjectId) ?? projects[0]

  const [description, setDescription] = React.useState('')
  const [starting, setStarting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  // A task whose run didn't start, so that trying again doesn't make a second one.
  const unstarted = React.useRef<{ taskId: string; projectId: string; description: string } | null>(null)

  const pipeline = usePipelineChoice(project.id, project.path)
  const text = description.trim()

  async function start(): Promise<void> {
    if (text === '' || starting) return
    setStarting(true)
    setError(null)
    try {
      let taskId = unstarted.current?.taskId
      if (unstarted.current?.projectId !== project.id || unstarted.current.description !== text) taskId = undefined
      if (taskId === undefined) {
        const task = await window.shopfloor.tasks.create(project.id, {
          title: titleFromDescription(text),
          description: text
        })
        taskId = task.id
        unstarted.current = { taskId, projectId: project.id, description: text }
      }
      await window.shopfloor.runs.submit(taskId, pipeline.name)
      pipeline.remember()
      guardNavigate(() => navigate(`/projects/${project.id}/tasks?taskId=${taskId}`))
    } catch (err) {
      setError(reasonOf(err))
      setStarting(false)
    }
  }

  return (
    <form
      aria-labelledby="hub-start-task"
      onSubmit={(e) => {
        e.preventDefault()
        void start()
      }}
      className="shrink-0 border-b border-border px-5 py-4"
    >
      <h1 id="hub-start-task" className="mb-2 text-lg font-bold text-text">
        What should be done?
      </h1>
      <Textarea
        aria-labelledby="hub-start-task"
        placeholder="Describe a task for an agent"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault()
            void start()
          }
        }}
        disabled={starting}
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            ariaLabel="Project"
            className="w-64"
            value={project.id}
            onValueChange={setPickedProjectId}
            disabled={starting}
            options={projects.map((p) => ({ value: p.id, label: p.name }))}
          />
          <PipelineSelect choice={pipeline} disabled={starting} />
        </div>
        <Button type="submit" loading={starting} disabled={starting || text === ''}>
          Start task
        </Button>
      </div>
      {error !== null && (
        <p role="alert" className="mt-2 text-sm text-error [overflow-wrap:anywhere]">
          {error}
        </p>
      )}
    </form>
  )
}
