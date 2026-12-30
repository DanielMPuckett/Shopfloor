import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ChevronLeft, ChevronRight, Lock, Pencil } from 'lucide-react'
import type { CourseSummary, LessonBlock, PlayerSidebar, SidebarLessonEntry } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { StateLabel, WORK_STATE } from '@components/ui/StateLabel'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { cn } from '@renderer/lib/utils'
import { LessonCodeTask } from './LessonCodeTask'
import { LessonQuiz } from './LessonQuiz'
import { RealProjectPicker } from './RealProjectPicker'

const LAMP: Record<Exclude<SidebarLessonEntry['status'], 'locked'>, { color: string; label: string }> = {
  done: { color: WORK_STATE.done.lamp, label: 'Done' },
  current: { color: WORK_STATE['needs-you'].lamp, label: 'Next' },
  available: { color: WORK_STATE.waiting.lamp, label: 'Open' }
}

function LessonList({ lessons, openId, onOpen }: { lessons: SidebarLessonEntry[]; openId: string | null; onOpen: (id: string) => void }): React.JSX.Element {
  return (
    <nav aria-label="Lessons" className="w-64 shrink-0 overflow-y-auto border-r border-border py-2">
      {lessons.map((l) => (
        <button
          key={l.id}
          type="button"
          disabled={l.status === 'locked'}
          aria-current={l.id === openId ? 'true' : undefined}
          onClick={() => onOpen(l.id)}
          className={cn('flex w-full items-center gap-2 px-4 py-1.5 text-left text-sm text-text disabled:text-text-faint', l.id === openId && 'bg-bg-raised')}
        >
          {l.status === 'locked' ? (
            <Lock size={10} aria-label="Locked" className="shrink-0" />
          ) : (
            <span role="img" aria-label={LAMP[l.status].label} className="size-2 shrink-0 rounded-full" style={{ background: LAMP[l.status].color }} />
          )}
          <span className="min-w-0 flex-1 truncate">{l.title}</span>
          {l.trackName != null && <span className="shrink-0 text-xs text-text-muted">{l.trackName}</span>}
        </button>
      ))}
    </nav>
  )
}

/** A block the learner has to pass before the lesson is finished. */
const isTask = (b: LessonBlock): boolean => b.kind === 'code-task' || (b.kind === 'quiz' && (b.questions ?? []).length > 0)

interface LessonProps {
  lesson: SidebarLessonEntry
  /** The tasks are about the learner's own project, and not about files in the lesson. */
  ownProject: boolean
  projectId: string | null
  onProject: (projectId: string) => void
  onChangeProject: () => void
  onFinish: () => void
}

function Lesson({ lesson, ownProject, projectId, onProject, onChangeProject, onFinish }: LessonProps): React.JSX.Element {
  const [blocks, setBlocks] = React.useState<LessonBlock[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const passed = React.useRef(new Set<string>())

  React.useEffect(() => {
    let showing = true
    window.shopfloor.lessonContent
      .listBlocks(lesson.id)
      .then((b) => showing && setBlocks(b))
      .catch((err: unknown) => showing && setError(errorReason(err, 'The lesson could not be read.')))
    return () => {
      showing = false
    }
  }, [lesson.id])

  function pass(block: LessonBlock): void {
    passed.current.add(block.id)
    if ((blocks ?? []).filter(isTask).every((b) => passed.current.has(b.id))) onFinish()
  }

  return (
    <article className="max-w-3xl">
      <h2 className="mb-4 text-lg font-semibold text-text">{lesson.title}</h2>
      {error != null && <p role="alert" className="text-sm text-error">{error}</p>}
      {blocks != null && (
        <div className="flex flex-col gap-6">
          {blocks.map((block) => {
            if (block.kind === 'text') return <p key={block.id} className="whitespace-pre-wrap text-sm leading-relaxed text-text">{block.textBody}</p>
            if (!isTask(block)) return null
            if (block.kind === 'quiz') return <LessonQuiz key={block.id} questions={block.questions ?? []} onPassed={() => pass(block)} />
            if (ownProject && projectId == null) {
              return (
                <div key={block.id} className="border-t border-border pt-4">
                  <RealProjectPicker onChoose={onProject} />
                </div>
              )
            }
            return (
              <LessonCodeTask
                key={block.id}
                lessonId={block.codeTaskLessonId ?? lesson.id}
                ownProjectId={ownProject ? projectId : null}
                onChangeProject={onChangeProject}
                onPassed={() => pass(block)}
              />
            )
          })}
          {lesson.status === 'done' ? (
            <div role="status" className="text-sm"><StateLabel state="done">Lesson finished</StateLabel></div>
          ) : (
            !blocks.some(isTask) && <Button className="self-start" onClick={onFinish}>Finish lesson</Button>
          )}
        </div>
      )}
    </article>
  )
}

export function CoursePlayer({ courseId }: { courseId: string }): React.JSX.Element {
  const navigate = useNavigate()
  const [course, setCourse] = React.useState<CourseSummary | null>(null)
  const [sidebar, setSidebar] = React.useState<PlayerSidebar | null>(null)
  const [openId, setOpenId] = React.useState<string | null>(null)
  const [projectId, setProjectId] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const loadLessons = React.useCallback(async (): Promise<void> => {
    const next = await window.shopfloor.courses.getSidebar(courseId)
    const open = next.lessons.filter((l) => l.status !== 'locked')
    setSidebar(next)
    setOpenId((now) => open.find((l) => l.id === now)?.id ?? open.find((l) => l.status === 'current')?.id ?? open.at(0)?.id ?? null)
  }, [courseId])

  React.useEffect(() => {
    void (async () => {
      try {
        const found = await window.shopfloor.courses.get(courseId)
        if (found == null) throw new Error('This course no longer exists.')
        const { realProjectId } = await window.shopfloor.courses.getEnrollment(courseId)
        await loadLessons()
        setProjectId(realProjectId)
        setCourse(found)
      } catch (err) {
        setError(errorReason(err, 'The course could not be read.'))
      }
    })()
  }, [courseId, loadLessons])

  if (sidebar == null || course == null) {
    return (
      <div className="flex flex-col items-start gap-3 p-6 text-sm">
        {error == null ? <p className="text-text-muted">Loading…</p> : <p role="alert" className="text-error">{error}</p>}
        <Button variant="outline" size="sm" onClick={() => navigate('/learn')}>All courses</Button>
      </div>
    )
  }

  async function save(call: Promise<void>): Promise<void> {
    try {
      await call
      await loadLessons()
    } catch (err) {
      toast.error(errorReason(err, 'It could not be saved.'))
    }
  }

  const open = sidebar.lessons.filter((l) => l.status !== 'locked')
  const at = open.findIndex((l) => l.id === openId)
  const lesson = open.at(at)

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-border px-4 py-2">
        <Button variant="ghost" size="icon" aria-label="All courses" onClick={() => navigate('/learn')}>
          <ArrowLeft size={16} />
        </Button>
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-text">{sidebar.courseTitle}</h1>
        <span role="status" className="text-sm text-text-muted">
          {sidebar.courseComplete ? <StateLabel state="done">Course finished</StateLabel> : `${sidebar.completedLessons} of ${sidebar.totalLessons} ${sidebar.totalLessons === 1 ? 'lesson' : 'lessons'}`}
        </span>
        {course.source !== 'set' && (
          <Button variant="outline" size="sm" leftIcon={<Pencil size={14} />} onClick={() => navigate(`/learn/${courseId}/edit`)}>Edit</Button>
        )}
      </header>
      <div className="flex min-h-0 flex-1">
        <LessonList lessons={sidebar.lessons} openId={openId} onOpen={setOpenId} />
        <div className="min-w-0 flex-1 overflow-y-auto p-6">
          {lesson == null ? (
            <p className="text-sm text-text-muted">This course has no lessons yet.</p>
          ) : (
            <Lesson
              key={lesson.id}
              lesson={lesson}
              ownProject={course.sandboxMode === 'real-project'}
              projectId={projectId}
              onProject={(id) =>
                void save(
                  window.shopfloor.courses.setRealProject(courseId, id).then(() => setProjectId(id))
                )
              }
              onChangeProject={() => setProjectId(null)}
              onFinish={() => void save(window.shopfloor.courses.completeLesson(courseId, lesson.id))}
            />
          )}
        </div>
      </div>
      <footer className="flex justify-between border-t border-border px-4 py-2">
        <Button variant="ghost" size="sm" leftIcon={<ChevronLeft size={14} />} disabled={at <= 0} onClick={() => setOpenId(open[at - 1].id)}>
          Previous
        </Button>
        <Button variant="secondary" size="sm" rightIcon={<ChevronRight size={14} />} disabled={at === -1 || at >= open.length - 1} onClick={() => setOpenId(open[at + 1].id)}>
          Next
        </Button>
      </footer>
      {sidebar.trackChoice != null && (
        <Dialog open onOpenChange={() => navigate('/learn')}>
          <DialogContent size="sm" title="Choose your track" onPointerDownOutside={(e) => e.preventDefault()}>
            <div className="flex flex-col gap-2">
              {sidebar.trackChoice.tracks.map(({ name }) => (
                <Button key={name} variant="outline" onClick={() => void save(window.shopfloor.courses.chooseTrack(courseId, name))}>{name}</Button>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
