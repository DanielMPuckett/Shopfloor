import * as React from 'react'
import { ArrowLeft } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import type { ExerciseResult, RunExercise } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { StateLabel } from '@components/ui/StateLabel'
import { Textarea } from '@components/ui/Textarea'
import { errorReason } from '@renderer/lib/error-reason'
import { useAppStore } from '@stores/appStore'

const draftKey = (id: string): string => `shopfloor:exercise:${id}`

function ExerciseEditor({ exercise }: { exercise: RunExercise }): React.JSX.Element {
  const [code, setCode] = React.useState(() => localStorage.getItem(draftKey(exercise.id)) ?? exercise.startingCode)
  const [checking, setChecking] = React.useState(false)
  const [completed, setCompleted] = React.useState(exercise.completed)
  const [result, setResult] = React.useState<ExerciseResult | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  function change(next: string): void {
    setCode(next)
    setResult(null)
    // Leaving the page is always fine: what was typed is there next time
    localStorage.setItem(draftKey(exercise.id), next)
  }

  async function submit(): Promise<void> {
    setChecking(true)
    setError(null)
    setResult(null)
    try {
      const checked = await window.shopfloor.exercises.submit(exercise.id, code)
      setResult(checked)
      if (checked.passed) setCompleted(true)
    } catch (err) {
      setError(errorReason(err, 'Your code could not be checked.'))
    }
    setChecking(false)
  }

  return (
    <div className="flex min-h-0 flex-1">
      <section aria-labelledby="exercise-change" className="flex min-w-0 flex-1 flex-col gap-2 border-r border-border p-5">
        <h2 id="exercise-change" className="text-sm font-semibold text-text">What the run wrote</h2>
        <pre className="min-h-0 flex-1 overflow-auto bg-floor p-3 font-mono text-xs leading-relaxed text-text">{exercise.change}</pre>
      </section>
      <section className="flex min-w-0 flex-1 flex-col gap-3 p-5">
        <h2 id="exercise-code" className="text-sm font-semibold text-text">Your code</h2>
        <Textarea
          aria-labelledby="exercise-code"
          spellCheck={false}
          className="h-[45vh] resize-y font-mono text-xs leading-relaxed"
          value={code}
          onChange={(e) => change(e.target.value)}
        />
        <div className="flex items-center gap-4">
          <Button loading={checking} disabled={checking || (completed && !exercise.hasCheck)} onClick={() => void submit()}>
            {exercise.hasCheck ? 'Check' : 'Mark as done'}
          </Button>
          <Button variant="ghost" disabled={checking || code === exercise.startingCode} onClick={() => change(exercise.startingCode)}>
            Start over
          </Button>
          {completed && <StateLabel state="done" className="text-sm" />}
        </div>
        {error != null && <p role="alert" className="text-sm text-error [overflow-wrap:anywhere]">{error}</p>}
        {result?.passed === false && (
          <div role="alert" className="flex min-h-0 flex-col gap-2 text-sm">
            <StateLabel state="needs-you">Not right yet</StateLabel>
            {result.output !== '' && <pre className="overflow-auto whitespace-pre-wrap bg-floor p-3 font-mono text-xs text-text">{result.output}</pre>}
          </div>
        )}
      </section>
    </div>
  )
}

/** An optional exercise about what a run changed. A model writes it the first time it is opened. */
export function Exercise(): React.JSX.Element {
  const { id: projectId, runId } = useParams<{ id: string; runId: string }>()
  const navigate = useNavigate()
  const projectPath = useAppStore((s) => s.projects.find((p) => p.id === projectId)?.path)
  const [exercise, setExercise] = React.useState<RunExercise | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    if (projectId == null || runId == null || projectPath == null) return
    let current = true
    setExercise(null)
    setError(null)
    window.shopfloor.exercises.open(projectPath, projectId, runId).then(
      (opened) => current && setExercise(opened),
      (err: unknown) => current && setError(errorReason(err, 'The exercise could not be written.'))
    )
    return () => {
      current = false
    }
  }, [projectId, projectPath, runId, attempt])

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-border px-3 py-3">
        <Button variant="ghost" size="icon" aria-label="Back" onClick={() => navigate(-1)}>
          <ArrowLeft size={16} />
        </Button>
        <h1 className="min-w-0 truncate text-lg font-bold text-text">{exercise?.title ?? 'Exercise'}</h1>
      </header>
      {exercise != null && <ExerciseEditor key={exercise.id} exercise={exercise} />}
      {exercise == null && error == null && <StateLabel state="running" className="p-6 text-sm">Writing an exercise about this change</StateLabel>}
      {error != null && (
        <div className="flex flex-col items-start gap-3 p-6">
          <p role="alert" className="text-sm text-error [overflow-wrap:anywhere]">{error}</p>
          <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
        </div>
      )}
    </div>
  )
}
