import * as React from 'react'
import { ArrowDown, ArrowUp, Play, Plus, X } from 'lucide-react'
import type { CodeTaskDryRunStatus, CodeTaskFiles, CodeTaskStageInput, CodeTaskStageSummary } from '@shared/ipc-types'
import { FieldRow } from '@components/pipeline/FieldRow'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { StateLabel, type WorkState } from '@components/ui/StateLabel'
import { Textarea } from '@components/ui/Textarea'
import { errorReason } from '@renderer/lib/error-reason'
import { cn } from '@renderer/lib/utils'
import type { Autosave } from '@renderer/lib/use-autosave'
import { CodeFiles } from './CodeFiles'
import { useAllowCommands } from './CourseCommands'
import { useTestProject } from './TestProject'

const TESTED: Record<CodeTaskDryRunStatus, { state: WorkState; text: string }> = {
  not_run: { state: 'needs-you', text: 'Not tested' },
  running: { state: 'running', text: 'Testing' },
  passed: { state: 'done', text: 'The check accepts the solution' },
  failed: { state: 'failed', text: 'The check does not accept the solution' }
}

const FILE_LISTS: Array<{ kind: keyof CodeTaskFiles; label: string }> = [
  { kind: 'starting', label: 'Starting files' },
  { kind: 'check', label: 'Check' },
  { kind: 'solution', label: 'Solution' }
]

interface Stage {
  id: string
  runCommand: string
  hints: string[]
  tested: CodeTaskDryRunStatus
}

const NEW_FILES: CodeTaskFiles = {
  starting: [{ path: 'main.js', content: '' }],
  check: [{ path: 'check.js', content: "const assert = require('node:assert')\n" }],
  solution: [{ path: 'main.js', content: '' }]
}

function fromSaved(s: CodeTaskStageSummary): Stage {
  // A test that was cut off by closing the app never finished
  const tested = s.dryRunStatus === 'running' ? 'not_run' : s.dryRunStatus
  return { id: s.id, runCommand: s.runCommand, hints: s.hints, tested }
}

function move<Item>(items: Item[], from: number, to: number): Item[] {
  const next = items.slice()
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

function Hints({ hints, onChange }: { hints: string[]; onChange: (hints: string[]) => void }): React.JSX.Element {
  return (
    <div className="flex flex-col gap-2">
      {hints.map((hint, i) => (
        <div key={i} className="flex items-start gap-1">
          <div className="flex-1">
            <Textarea
              className="min-h-[56px]"
              aria-label={`Hint ${i + 1}`}
              value={hint}
              onChange={(e) => onChange(hints.map((h, at) => (at === i ? e.target.value : h)))}
            />
          </div>
          <Button variant="ghost" size="icon" aria-label={`Move hint ${i + 1} up`} disabled={i === 0} onClick={() => onChange(move(hints, i, i - 1))}>
            <ArrowUp size={14} />
          </Button>
          <Button variant="ghost" size="icon" aria-label={`Move hint ${i + 1} down`} disabled={i === hints.length - 1} onClick={() => onChange(move(hints, i, i + 1))}>
            <ArrowDown size={14} />
          </Button>
          <Button variant="ghost" size="icon" aria-label={`Remove hint ${i + 1}`} onClick={() => onChange(hints.filter((_, at) => at !== i))}>
            <X size={14} />
          </Button>
        </div>
      ))}
      <Button variant="ghost" size="sm" className="self-start" leftIcon={<Plus size={14} />} onClick={() => onChange([...hints, ''])}>
        Add hint
      </Button>
    </div>
  )
}

export interface CodeTaskEditorProps {
  courseId: string
  lessonId: string
  /** The learner works in a project of their own, so there are no files to start from. */
  ownProject: boolean
  autosave: Autosave
}

/** The code task of a lesson: its stages, and for each one the files, the check and the hints. */
export function CodeTaskEditor({ courseId, lessonId, ownProject, autosave }: CodeTaskEditorProps): React.JSX.Element {
  const [stages, setStages] = React.useState<Stage[] | null>(null)
  const [files, setFiles] = React.useState<Record<string, CodeTaskFiles | undefined>>({})
  const [stageId, setStageId] = React.useState<string | null>(null)
  const [list, setList] = React.useState<keyof CodeTaskFiles>('starting')
  const [output, setOutput] = React.useState<Record<string, string | undefined>>({})
  const [error, setError] = React.useState<string | null>(null)
  const { queue, drop, flush } = autosave
  const allowCommands = useAllowCommands()
  const project = useTestProject(courseId)

  const saveStages = React.useCallback(
    (next: Stage[]): void => {
      setStages(next)
      const inputs = next.map((s): CodeTaskStageInput => ({ id: s.id, runCommand: s.runCommand, hints: s.hints }))
      queue(`lesson:${lessonId}:stages`, () => window.shopfloor.codeTask.saveStages(lessonId, inputs))
    },
    [lessonId, queue]
  )

  const addStage = React.useCallback(
    (before: Stage[]): void => {
      const id = crypto.randomUUID()
      setStageId(id)
      saveStages([...before, { id, runCommand: 'node check.js', hints: [], tested: 'not_run' }])
      // In the learner's own project nothing is put next to the check.
      const newFiles = ownProject ? { ...NEW_FILES, starting: [], solution: [] } : NEW_FILES
      setFiles((f) => ({ ...f, [id]: newFiles }))
      queue(`lesson:${lessonId}:files:${id}`, () => window.shopfloor.codeTask.saveFiles(id, newFiles))
    },
    [lessonId, ownProject, queue, saveStages]
  )

  React.useEffect(() => {
    let showing = true
    void (async () => {
      try {
        // What is still waiting to be saved belongs in what is read
        await flush()
        const saved = await window.shopfloor.codeTask.listStages(lessonId)
        const all = await Promise.all(saved.map(async (s) => [s.id, await window.shopfloor.codeTask.getFiles(s.id)] as const))
        if (!showing) return
        if (saved.length === 0) {
          addStage([])
          return
        }
        setFiles(Object.fromEntries(all))
        setStages(saved.map(fromSaved))
        setStageId(saved[0].id)
      } catch (err) {
        if (showing) setError(errorReason(err, 'The code task could not be read.'))
      }
    })()
    return () => {
      showing = false
    }
  }, [lessonId, flush, addStage])

  if (error != null) return <p role="alert" className="text-sm text-error">{error}</p>
  const stage = stages?.find((s) => s.id === stageId)
  const stageFiles = stage == null ? undefined : files[stage.id]
  if (stages == null || stage == null || stageFiles == null) return <p className="text-sm text-text-muted">Loading…</p>

  const change = (patch: Partial<Stage>): void => saveStages(stages.map((s) => (s.id === stage.id ? { ...s, ...patch } : s)))
  const setTested = (id: string, tested: CodeTaskDryRunStatus): void =>
    setStages((all) => all?.map((s) => (s.id === id ? { ...s, tested } : s)) ?? null)

  function changeFiles(next: CodeTaskFiles, id: string): void {
    setFiles((f) => ({ ...f, [id]: next }))
    setTested(id, 'not_run')
    queue(`lesson:${lessonId}:files:${id}`, () => window.shopfloor.codeTask.saveFiles(id, next))
  }

  function removeStage(id: string): void {
    const rest = (stages ?? []).filter((s) => s.id !== id)
    drop(`lesson:${lessonId}:files:${id}`)
    setStageId(rest[0].id)
    saveStages(rest)
  }

  async function test(id: string): Promise<void> {
    setTested(id, 'running')
    setOutput((o) => ({ ...o, [id]: undefined }))
    if (!(await flush())) {
      setTested(id, 'not_run')
      return
    }
    try {
      if (ownProject && !(await project.ready())) return setTested(id, 'not_run')
      if (!(await allowCommands())) return setTested(id, 'not_run')
      const result = await window.shopfloor.codeTask.dryRunStage(id)
      setTested(id, result.passed ? 'passed' : 'failed')
      setOutput((o) => ({ ...o, [id]: result.output }))
    } catch (err) {
      setTested(id, 'not_run')
      setOutput((o) => ({ ...o, [id]: errorReason(err, 'The check could not run.') }))
    }
  }

  const lists = ownProject ? FILE_LISTS.filter((l) => l.kind === 'check') : FILE_LISTS
  const openList = lists.find((l) => l.kind === list) ?? lists[0]
  const { state, text } = TESTED[stage.tested]
  const said = output[stage.id]?.trim()

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-1">
        {stages.length > 1 &&
          stages.map((s, i) => (
            <Button key={s.id} size="sm" variant={s === stage ? 'secondary' : 'ghost'} aria-pressed={s === stage} onClick={() => setStageId(s.id)}>
              Stage {i + 1}
            </Button>
          ))}
        <Button size="sm" variant="ghost" leftIcon={<Plus size={14} />} onClick={() => addStage(stages)}>
          Add stage
        </Button>
        {stages.length > 1 && (
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => removeStage(stage.id)}>
            Remove stage {stages.indexOf(stage) + 1}
          </Button>
        )}
      </div>

      <div>
        <div role="group" aria-label="Files" className="flex gap-4">
          {lists.map(({ kind, label }) => (
            <button
              key={kind}
              type="button"
              aria-pressed={kind === openList.kind}
              onClick={() => setList(kind)}
              className={cn('border-b-2 py-1.5 text-sm', kind === openList.kind ? 'border-text text-text' : 'border-transparent text-text-muted hover:text-text')}
            >
              {label}
            </button>
          ))}
        </div>
        <CodeFiles
          key={`${stage.id}/${openList.kind}`}
          id={`${stage.id}/${openList.kind}`}
          label={openList.label}
          files={stageFiles[openList.kind]}
          onChange={(next) => changeFiles({ ...stageFiles, [openList.kind]: next }, stage.id)}
        />
      </div>

      <FieldRow label="Command that runs the check">
        <Input
          className="font-mono"
          value={stage.runCommand}
          onChange={(e) => change({ runCommand: e.target.value, tested: 'not_run' })}
        />
      </FieldRow>

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-3 text-sm">
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Play size={14} />}
            disabled={stage.tested === 'running' || stage.runCommand.trim() === ''}
            onClick={() => void test(stage.id)}
          >
            Test the check
          </Button>
          <StateLabel state={state}>{text}</StateLabel>
          {ownProject && project.view}
        </div>
        {said != null && said !== '' && (
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap bg-floor p-3 font-mono text-xs text-text-muted">{said}</pre>
        )}
      </div>

      <FieldRow group label="Hints">
        <Hints hints={stage.hints} onChange={(hints) => change({ hints })} />
      </FieldRow>
    </div>
  )
}
