import * as React from 'react'
import { Check, Copy, GraduationCap, X } from 'lucide-react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Button } from '@components/ui/Button'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { cn } from '@renderer/lib/utils'
import { TOOL_LESSONS } from '.'
import type { LessonPage, ToolLesson } from './lesson'
import { toolScreen } from '@renderer/lib/send-to'
import { findTool } from '@shared/tools'

/** The open lesson is part of the address, so that Learn can link to it and a reload keeps it. */
export const LESSON_PARAM = 'lesson'

function useOpenLesson(toolId: string, lessons: readonly ToolLesson[]): { own: ToolLesson[]; open: ToolLesson | undefined; show: (id: string | null) => void } {
  const { search, state } = useLocation()
  const navigate = useNavigate()
  const own = lessons.filter((lesson) => lesson.tool === toolId)
  const params = new URLSearchParams(search)
  return {
    own,
    open: own.find((lesson) => lesson.id === params.get(LESSON_PARAM)),
    show: (id) => {
      if (id == null) params.delete(LESSON_PARAM)
      else params.set(LESSON_PARAM, id)
      // The state holds what was sent to this tool
      void navigate({ search: params.toString() }, { replace: true, state })
    }
  }
}

interface ToolLessonProps {
  toolId: string
  lessons?: readonly ToolLesson[]
}

/** In the header of every tool. Opens the lesson that the learner should do next. */
export function LearnButton({ toolId, lessons = TOOL_LESSONS }: ToolLessonProps): React.JSX.Element | null {
  const { own, open, show } = useOpenLesson(toolId, lessons)
  if (own.length === 0) return null

  async function toggle(): Promise<void> {
    if (open != null) return show(null)
    const progress = await window.shopfloor.toolLessons.progress().catch(() => [])
    const next = own.find((lesson) => !progress.some((p) => p.lessonId === lesson.id && p.finishedAt != null))
    show((next ?? own[0]).id)
  }
  return (
    <Button variant="ghost" size="sm" leftIcon={<GraduationCap size={14} />} aria-pressed={open != null} onClick={() => void toggle()}>
      Learn
    </Button>
  )
}

/** The open lesson, to the right of the tool. `state` is what its steps check. */
export function LessonPanel({ toolId, state, here = 'tool', onMake, className, lessons = TOOL_LESSONS }: ToolLessonProps & { state: unknown; here?: LessonPage; onMake?: () => Promise<void>; className?: string }): React.JSX.Element | null {
  const { own, open, show } = useOpenLesson(toolId, lessons)
  return open == null ? null : <OpenLesson key={open.id} lesson={open} others={own.filter((l) => l !== open)} state={state} here={here} onMake={onMake} onShow={show} className={className} />
}

function OpenLesson({ lesson, others, state, here, onMake, onShow, className }: { lesson: ToolLesson; others: ToolLesson[]; state: unknown; here: LessonPage; onMake?: () => Promise<void>; onShow: (id: string | null) => void; className?: string }): React.JSX.Element {
  const { steps } = lesson
  /** Null until it is known how far the learner was. */
  const [at, setAt] = React.useState<number | null>(null)
  const [start, setStart] = React.useState(state)
  const latest = React.useRef(state)
  latest.current = state
  // Undoing it afterwards doesn't take the step back
  const [did, setDid] = React.useState(false)

  React.useEffect(() => {
    let left = false
    const begin = (stepsDone: number): void => {
      if (left) return
      setStart(latest.current)
      setAt(Math.min(stepsDone, steps.length))
    }
    window.shopfloor.toolLessons.progress().then(
      (all) => begin(all.find((p) => p.lessonId === lesson.id)?.stepsDone ?? 0),
      () => begin(0)
    )
    return () => {
      left = true
    }
  }, [lesson.id, steps.length])

  const step = at != null ? steps[at] : undefined
  const elsewhere = step?.page != null && step.page !== here ? step.page : null
  const passed = did || (step != null && elsewhere == null && (step.done == null || step.done(state, start)))
  React.useEffect(() => {
    if (step?.done != null && passed) setDid(true)
  }, [step, passed])

  function goTo(next: number): void {
    setAt(next)
    setStart(state)
    setDid(false)
    window.shopfloor.toolLessons
      .save(lesson.id, next, next === steps.length)
      .catch((err: unknown) => toast.error(errorReason(err, 'Your progress could not be saved')))
  }

  return (
    <aside aria-label="Lesson" className={cn('flex w-80 shrink-0 flex-col overflow-auto border-l border-border bg-bg-subtle p-4 max-lg:max-h-1/2 max-lg:w-full max-lg:border-l-0 max-lg:border-t', className)}>
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 text-sm font-semibold text-text">{lesson.title}</h2>
        <Button variant="ghost" size="sm" aria-label="Close lesson" onClick={() => onShow(null)}>
          <X size={14} aria-hidden="true" />
        </Button>
      </div>
      {at != null && step != null && (
        <>
          <p className="mb-4 text-xs text-text-muted">Step {at + 1} of {steps.length}</p>
          <h3 className="mb-2 text-sm font-medium text-text">{step.title}</h3>
          <p className="text-sm text-text">{step.text}</p>
          {elsewhere != null && <OtherPage page={elsewhere} lesson={lesson} />}
          {step.make != null && elsewhere == null && onMake != null && (
            <Button size="sm" variant="secondary" className="mt-3 self-start" disabled={passed} onClick={() => void onMake().catch((err: unknown) => toast.error('It could not be made', { description: errorReason(err, 'Please try again.') }))}>{step.make}</Button>
          )}
          {step.practice === true && <PracticeCommand lessonId={lesson.id} />}
          {step.done != null && elsewhere == null && (
            <p aria-live="polite" className="mt-3 flex items-center gap-1.5 text-sm text-text-muted">
              {passed ? <><Check size={14} aria-hidden="true" className="text-success" /> You did it</> : (step.hint ?? 'Waiting for you to do this')}
            </p>
          )}
          <div className="mt-4 flex items-center gap-2">
            {at > 0 && <Button variant="outline" size="sm" onClick={() => goTo(at - 1)}>Back</Button>}
            <Button size="sm" disabled={!passed} onClick={() => goTo(at + 1)}>{at + 1 === steps.length ? 'Finish' : 'Next'}</Button>
            {!passed && <Button variant="ghost" size="sm" onClick={() => goTo(at + 1)}>Skip step</Button>}
          </div>
        </>
      )}
      {at === steps.length && (
        <>
          <p className="my-4 text-sm text-text">You finished this lesson.</p>
          <div className="flex flex-col items-start gap-2">
            {others.map((other) => (
              <Button key={other.id} size="sm" onClick={() => onShow(other.id)}>{other.title}</Button>
            ))}
            <Button variant="outline" size="sm" onClick={() => goTo(0)}>Start again</Button>
          </div>
        </>
      )}
    </aside>
  )
}

function OtherPage({ page, lesson }: { page: LessonPage; lesson: ToolLesson }): React.JSX.Element {
  const { id: projectId = '' } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const address = page === 'pipelines' ? `/projects/${projectId}/pipeline` : toolScreen(projectId, lesson.tool)
  return (
    <Button size="sm" className="mt-3 self-start" onClick={() => void navigate(`${address}?${LESSON_PARAM}=${lesson.id}`)}>
      Open {page === 'pipelines' ? 'Pipelines' : (findTool(lesson.tool)?.name ?? 'the tool')}
    </Button>
  )
}

function PracticeCommand({ lessonId }: { lessonId: string }): React.JSX.Element {
  const { id: projectId = '' } = useParams<{ id: string }>()
  const [command, setCommand] = React.useState<string | null>(null)
  const [problem, setProblem] = React.useState<string | null>(null)
  React.useEffect(() => {
    window.shopfloor.toolLessons.practice(projectId, lessonId).then(setCommand, (err: unknown) => setProblem(errorReason(err, 'The practice program could not be made.')))
  }, [projectId, lessonId])

  if (problem != null) return <p role="alert" className="mt-3 text-sm text-error">{problem}</p>
  return (
    <div className="mt-3 flex items-start gap-2 bg-floor p-2">
      <code className="min-w-0 flex-1 break-all font-mono text-xs text-text">{command}</code>
      <Button
        variant="ghost"
        size="sm"
        aria-label="Copy the command"
        disabled={command == null}
        onClick={() => void navigator.clipboard.writeText(command ?? '').then(() => toast.success('Copied'), () => toast.error('It could not be copied'))}
      >
        <Copy size={14} aria-hidden="true" />
      </Button>
    </div>
  )
}
