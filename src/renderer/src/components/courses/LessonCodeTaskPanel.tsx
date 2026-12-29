import * as React from 'react'
import { Button } from '@components/ui/Button'
import { StateLabel } from '@components/ui/StateLabel'
import { Textarea } from '@components/ui/Textarea'
import { errorReason } from '@renderer/lib/error-reason'
import type { CodeTaskStageSummary } from '@shared/ipc-types'

// The learner's side of a code task: the stage's starting files to edit, and an explicit
// "Check my work" that runs the hidden check against them in a disposable copy (never on
// save). Stage N+1 opens once stage N passes. Progress is kept for this visit only: nothing
// reads past stage results back yet.

type CheckState = 'idle' | 'running' | 'passed' | 'failed'

interface SourceFile {
  path: string
  content: string
}

export interface LessonCodeTaskPanelProps {
  codeTaskLessonId: string
  isRealProjectCourse: boolean
  onAllStagesPassed: () => void
}

export function LessonCodeTaskPanel({
  codeTaskLessonId,
  isRealProjectCourse,
  onAllStagesPassed
}: LessonCodeTaskPanelProps): React.JSX.Element | null {
  const [stages, setStages] = React.useState<CodeTaskStageSummary[] | null>(null)
  const [stageIndex, setStageIndex] = React.useState(0)
  const [files, setFiles] = React.useState<SourceFile[]>([])
  const [state, setState] = React.useState<CheckState>('idle')
  const [output, setOutput] = React.useState('')
  const [hintsShown, setHintsShown] = React.useState(0)
  const [loadError, setLoadError] = React.useState<string | null>(null)

  React.useEffect(() => {
    setStages(null)
    setStageIndex(0)
    window.shopfloor.codeTask.listStages(codeTaskLessonId).then(setStages, (err: unknown) =>
      setLoadError(errorReason(err, 'The task could not be read.'))
    )
  }, [codeTaskLessonId])

  const stage = stages?.[stageIndex]
  const stageId = stage?.id

  React.useEffect(() => {
    setFiles([])
    setState('idle')
    setOutput('')
    setHintsShown(0)
    if (stageId === undefined) return
    let cancelled = false
    window.shopfloor.codeTask.startingFiles(stageId).then(
      (found) => {
        if (!cancelled) setFiles(found)
      },
      (err: unknown) => {
        if (!cancelled) setLoadError(errorReason(err, 'The starting files could not be read.'))
      }
    )
    return () => {
      cancelled = true
    }
  }, [stageId])

  if (loadError != null) return <p role="alert" className="text-sm text-error">{loadError}</p>
  if (stages == null || stage == null) return null

  const isLastStage = stageIndex === stages.length - 1

  async function check(id: string): Promise<void> {
    setState('running')
    setOutput('')
    try {
      const result = await window.shopfloor.codeTask.submitStage(id, files)
      setOutput(result.output)
      setState(result.passed ? 'passed' : 'failed')
      if (result.passed && isLastStage) onAllStagesPassed()
    } catch (err) {
      setState('failed')
      setOutput(errorReason(err, 'The check could not run.'))
    }
  }

  return (
    <section aria-label="Code task" className="flex flex-col gap-3 border-y border-border py-3">
      {stages.length > 1 && (
        <h3 className="text-sm font-semibold text-text">
          Stage {stageIndex + 1} of {stages.length}
        </h3>
      )}

      {isRealProjectCourse && <p className="text-sm text-text-muted">This check runs against your own project.</p>}

      {files.map((file) => (
        <label key={file.path} className="flex flex-col gap-1">
          <span className="font-mono text-xs text-text-muted">{file.path}</span>
          <Textarea
            className="min-h-40 font-mono text-xs"
            spellCheck={false}
            value={file.content}
            onChange={(e) => {
              const content = e.target.value
              setFiles((prev) => prev.map((f) => (f.path === file.path ? { ...f, content } : f)))
              if (state === 'failed') setState('idle')
            }}
          />
        </label>
      ))}

      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" loading={state === 'running'} onClick={() => void check(stage.id)}>
          Check my work
        </Button>
        {state === 'passed' && !isLastStage && (
          <Button size="sm" variant="outline" onClick={() => setStageIndex((i) => i + 1)}>
            Next stage
          </Button>
        )}
        {hintsShown < stage.hints.length && (
          <Button size="sm" variant="ghost" onClick={() => setHintsShown((n) => n + 1)}>
            Show a hint
          </Button>
        )}
        <span role="status" className="text-sm">
          {state === 'running' && <StateLabel state="running">Checking</StateLabel>}
          {state === 'passed' && <StateLabel state="done">{isLastStage ? 'All stages passed' : 'Stage passed'}</StateLabel>}
          {state === 'failed' && <StateLabel state="failed">Not passing yet</StateLabel>}
        </span>
      </div>

      {hintsShown > 0 && (
        <ul className="list-disc pl-5 text-sm text-text-muted">
          {stage.hints.slice(0, hintsShown).map((hint) => (
            <li key={hint}>{hint}</li>
          ))}
        </ul>
      )}

      {output !== '' && (
        <pre
          tabIndex={0}
          aria-label="Check output"
          className="max-h-48 overflow-auto bg-floor p-3 font-mono text-xs whitespace-pre-wrap text-text-muted"
        >
          {output}
        </pre>
      )}
    </section>
  )
}
