import * as React from 'react'
import { FolderOpen, Play, RotateCcw } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { CodeTaskFile, CodeTaskStageSummary } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { StateLabel } from '@components/ui/StateLabel'
import { errorReason } from '@renderer/lib/error-reason'
import { CodeFiles } from './CodeFiles'
import { useAllowCommands } from './CourseCommands'

type Check = { kind: 'idle' } | { kind: 'running' } | { kind: 'passed' | 'failed'; output: string } | { kind: 'error'; reason: string }

/** What the learner did in a stage. Kept, so that leaving the lesson loses nothing. */
interface Work {
  files: CodeTaskFile[]
  passed: boolean
}

const workKey = (stageId: string): string => `shopfloor:course-work:${stageId}`

function readWork(stageId: string): Work | null {
  try {
    return JSON.parse(localStorage.getItem(workKey(stageId)) ?? 'null') as Work | null
  } catch {
    return null
  }
}

interface StageWork extends CodeTaskStageSummary {
  starting: CodeTaskFile[]
  work: Work
}

async function load(lessonId: string): Promise<StageWork[]> {
  const stages = await window.shopfloor.codeTask.listStages(lessonId)
  return Promise.all(
    stages.map(async (stage) => {
      const { starting } = await window.shopfloor.codeTask.getFiles(stage.id)
      return { ...stage, starting, work: readWork(stage.id) ?? { files: starting, passed: false } }
    })
  )
}

export interface LessonCodeTaskProps {
  /** The lesson whose code task this is. */
  lessonId: string
  /** The learner's own project when the task is about that, so there is nothing to edit here. */
  ownProjectId: string | null
  onChangeProject: () => void
  /** Called once every stage is passed. */
  onPassed: () => void
}

/** The learner's side of a code task: edit the files, check them, take a hint. */
export function LessonCodeTask({ lessonId, ownProjectId, onChangeProject, onPassed }: LessonCodeTaskProps): React.JSX.Element | null {
  const [stages, setStages] = React.useState<StageWork[] | null>(null)
  const [at, setAt] = React.useState(0)
  const [check, setCheck] = React.useState<Check>({ kind: 'idle' })
  const [hintsShown, setHintsShown] = React.useState(0)
  const [error, setError] = React.useState<string | null>(null)
  const [resets, setResets] = React.useState(0)
  const allowCommands = useAllowCommands()
  const navigate = useNavigate()
  const ownProject = ownProjectId != null

  React.useEffect(() => {
    let showing = true
    load(lessonId)
      .then((all) => {
        if (!showing) return
        const next = all.findIndex((s) => !s.work.passed)
        setStages(all)
        setAt(next === -1 ? 0 : next)
      })
      .catch((err: unknown) => showing && setError(errorReason(err, 'The code task could not be read.')))
    return () => {
      showing = false
    }
  }, [lessonId])

  if (error != null) return <p role="alert" className="text-sm text-error">{error}</p>
  const stage = stages?.at(at)
  if (stages == null || stage == null) return null
  const { work, hints } = stage

  function setWork(id: string, next: Work): void {
    localStorage.setItem(workKey(id), JSON.stringify(next))
    setStages((all) => all?.map((s) => (s.id === id ? { ...s, work: next } : s)) ?? null)
  }

  async function checkWork(id: string): Promise<void> {
    setCheck({ kind: 'running' })
    try {
      if (!(await allowCommands())) return setCheck({ kind: 'idle' })
      const result = await window.shopfloor.codeTask.submitStage(id, ownProject ? [] : work.files)
      setCheck({ kind: result.passed ? 'passed' : 'failed', output: result.output.trim() })
      if (!result.passed) return
      setWork(id, { ...work, passed: true })
      if (at === (stages ?? []).length - 1) onPassed()
    } catch (err) {
      setCheck({ kind: 'error', reason: errorReason(err, 'The check could not run.') })
    }
  }

  function open(index: number): void {
    setAt(index)
    setCheck({ kind: 'idle' })
    setHintsShown(0)
  }

  return (
    <section aria-label="Code task" className="flex flex-col gap-3 text-sm">
      {stages.length > 1 && <h3 className="font-semibold text-text">Stage {at + 1} of {stages.length}</h3>}
      {!ownProject && (
        <CodeFiles
          key={`${stage.id}/${resets}`}
          id={`${stage.id}/work-${resets}`}
          label="Your files"
          files={work.files}
          onChange={(files) => {
            setWork(stage.id, { ...work, files })
            if (check.kind !== 'running') setCheck({ kind: 'idle' })
          }}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" leftIcon={<Play size={14} />} disabled={check.kind === 'running'} onClick={() => void checkWork(stage.id)}>
          Check my work
        </Button>
        {ownProjectId != null && (
          <Button size="sm" variant="outline" leftIcon={<FolderOpen size={14} />} onClick={() => navigate(`/projects/${ownProjectId}/tasks`)}>
            Open the project
          </Button>
        )}
        {ownProject && <Button size="sm" variant="ghost" onClick={onChangeProject}>Use another project</Button>}
        {hintsShown < hints.length && (
          <Button size="sm" variant="outline" onClick={() => setHintsShown(hintsShown + 1)}>
            {hintsShown === 0 ? 'Show a hint' : 'Show the next hint'}
          </Button>
        )}
        {!ownProject && work.files !== stage.starting && (
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<RotateCcw size={14} />}
            onClick={() => {
              setWork(stage.id, { ...work, files: stage.starting })
              setResets(resets + 1)
              setCheck({ kind: 'idle' })
            }}
          >
            Start over
          </Button>
        )}
        <span role="status" className="ml-2">
          {check.kind === 'running' && <StateLabel state="running">Checking</StateLabel>}
          {check.kind === 'passed' && <StateLabel state="done">Passed</StateLabel>}
          {check.kind === 'failed' && <StateLabel state="failed">Not passed yet</StateLabel>}
          {check.kind === 'error' && <StateLabel state="failed">{check.reason}</StateLabel>}
        </span>
        {check.kind === 'passed' && at < stages.length - 1 && (
          <Button size="sm" variant="secondary" className="ml-auto" onClick={() => open(at + 1)}>Next stage</Button>
        )}
      </div>
      {(check.kind === 'passed' || check.kind === 'failed') && check.output !== '' && (
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap bg-floor p-3 font-mono text-xs text-text-muted">{check.output}</pre>
      )}
      {hintsShown > 0 && (
        <ol aria-label="Hints" className="list-decimal pl-5 text-text-muted">
          {hints.slice(0, hintsShown).map((hint, i) => <li key={i}>{hint}</li>)}
        </ol>
      )}
    </section>
  )
}
